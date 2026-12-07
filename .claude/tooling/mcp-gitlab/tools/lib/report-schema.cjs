// VENDORED from agent-core@v2.50.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/report-schema.cjs — validation, rendering and parsing for the
 * `kekrop-task-report/1` execution report (#254), whose
 * companion JSON Schema ships at
 * `tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json`. Never
 * auto-discovered as a tool (see gitlab-context.cjs's header for why a file
 * under tools/lib/ is invisible to server.cjs's scan).
 *
 * Every validator here returns the same refusal shape `policy.cjs` already
 * established — `{ok:false, rule, reason, ...}` — never a bare boolean, so a
 * tool handler can hand the reason straight to the calling agent.
 *
 * Data Principles this module enforces on WRITE:
 *   - a dispatch entry's token split (`input`/`output`/`cache_read`/
 *     `cache_write`/`cache_write_1h`/`tokens`) sits FLAT on the dispatch
 *     entry itself, exactly as the
 *     shipped JSON Schema shows — never nested under a `tokens` sub-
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
 *     as "nothing to mine"; an empty object `{}` is refused too, for the
 *     same reason omission is. #344 also introduced the literal sentinel
 *     string `"none"` as the one honest way to say there is genuinely
 *     nothing to mine — withdrawn by #478 once #477 made mining
 *     unconditional (see `validateMinedFields`'s own decision record
 *     below): `"none"` is refused too now, by name;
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
const { validateValue: schemaValidateValue } = require('../../schema-validate.cjs');
const { BASE_SCHEMA, resolveRef } = require('./report-schema-store.cjs');
const { isKnownTokenSplitUnmeasurableReason } = require('./token-split-reason.cjs');
// agent-core Task #613: session_id is no longer caller input — buildDispatchEntry
// derives it from this server's own process environment instead of trusting a
// value a caller typed by hand. See session-id.cjs's own header for why.
const { deriveSessionId } = require('./session-id.cjs');
// park-schema.cjs does not require this module, so there is no cycle (#866).
const { findParkFence } = require('./park-schema.cjs');
// TOKEN_FIELDS's canonical source is token-split-completeness.cjs, NOT a
// local literal here (agent-core Task #550 rework r1, reviewer-found: the
// original fix declared its OWN copy of this six-name list to sidestep a
// require() cycle, reproducing the exact "two independent definitions of
// one entity" defect this project already caught twice today, #545/#549 —
// see token-split-completeness.cjs's own header for why THAT module is the
// leaf and this one imports from it, never the other way round).
const { TOKEN_FIELDS, isLegacyScalarOnly } = require('./token-split-completeness.cjs');

const REPORT_SCHEMA = 'kekrop-task-report/1';
// DERIVED from the shipped schema file (#486), never a second hand-written
// mirror of it — see BASE_SCHEMA.properties.dispatches.items.properties.kind.
const DISPATCH_KINDS = BASE_SCHEMA.properties.dispatches.items.properties.kind.enum;

// Same fenced-block shape as policy.cjs's own DEPENDS_ON_FENCE_RE, but the
// schema tag lives INSIDE the JSON body here (`"schema": "..."`), not in the
// fence's own info string — the shape the shipped JSON Schema's illustrative
// block uses (```json ... "schema": "kekrop-task-report/1" ...```),
// reused rather than reinvented.
// \r? so a note body with CRLF line endings (edited in the GitLab UI on Windows) is read like its LF twin.
const JSON_FENCE_RE = /```json\r?\n([\s\S]*?)\r?\n```/g;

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
  let report = null;
  let lastReportIndex = -1;
  // eslint-disable-next-line no-cond-assign -- draining every fence in one pass is the point
  while ((match = JSON_FENCE_RE.exec(text)) !== null) {
    let parsed;
    try {
      parsed = JSON.parse(match[1]);
    } catch (_ignored) {
      continue;
    }
    if (parsed && parsed.schema === REPORT_SCHEMA) {
      if (report === null) report = parsed;
      lastReportIndex = match.index;
    }
  }
  // A park comment carries the user's question verbatim, so it may quote a
  // report fence (#866). The note is a park note when its real, LAST park
  // fence comes after every report-tagged fence; such a note is never the
  // report. A report note that merely quotes a park fence earlier keeps
  // winning, since its own report fence is later.
  if (report !== null) {
    const park = findParkFence(text);
    if (park && park.index > lastReportIndex) return null;
  }
  return report;
}

/**
 * Finds the report note among a Task's notes (as returned by
 * `tools/lib/notes.cjs`'s `listNotes`). Returns `null` when no note carries a
 * `kekrop-task-report/1` fence at all. `report_open` never mints a second
 * note for the same Task under its OWN normal operation: an OPEN draft is
 * REUSED, never duplicated, and a FINALIZED report still refuses a second
 * `report_open` outright (see `report-open.cjs`, #513) — but that write-time
 * invariant is a different guarantee from what THIS function does about a
 * Task that somehow ends up with more than one anyway (a pre-#513/#512
 * history, a direct GitLab edit, or any other path outside `report_open`'s
 * own control) — see DUPLICATE REFUSAL below.
 *
 * DUPLICATE REFUSAL (#514). More than one report-shaped note on the same
 * Task is now an ERROR, thrown outright and naming every matching note id —
 * never a silent "most recent wins" pick the way this function used to
 * behave (searching notes newest-first and returning the first match was
 * only ever "defense in depth", never the primary mechanism, per this
 * comment's own former wording). agent-core #512 (merged) removed every
 * existing duplicate group-wide, so nothing is currently in that state, and
 * landing the refusal now can never trip on a pre-existing one. Every OTHER
 * caller of this function reaches the refusal automatically —
 * `tools/lib/handler-utils.cjs`'s `withClient` turns any thrown `Error` into
 * a refused tool result — except `item-close.cjs`'s own `checkTaskReportGate`,
 * which does not go through `withClient` and instead catches this error
 * itself, folding its message into that function's own refusal-string
 * return contract (see that function's header).
 *
 * MISSING-`draft`-KEY NORMALIZATION (#514). A report fence that carries no
 * `"draft"` key at all is normalized to `draft: false` (FINALIZED) here,
 * once, for every caller. `report_open` has always written this key at
 * creation, so its absence can only mean a note written before the field
 * existed — never an in-progress draft masquerading as one. (Five such
 * reports existed at the time of this decision: agent-core #76 and
 * kekrop-framework/back/core #165/#186/#187/#188 — repaired in place by
 * this same Task's one-off data-repair script, since deleted; this
 * normalization is what makes them read back correctly regardless.)
 */
function findReportNote(notes) {
  const list = Array.isArray(notes) ? notes.slice().reverse() : [];
  const matches = [];
  for (const note of list) {
    const report = extractReport(note.body);
    if (report) matches.push({ note, report });
  }
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    const ids = matches.map((m) => m.note.id).join(', ');
    throw new Error(
      `report-note-duplicate: this Task carries ${matches.length} kekrop-task-report/1-shaped notes ` +
        `(note ids: ${ids}) — refuses to silently pick one`,
    );
  }
  const { note, report } = matches[0];
  if (report.draft === undefined) {
    report.draft = false;
  }
  return { note, report };
}

/**
 * Validates the FLAT token-split fields carried directly on one dispatch
 * entry (`entry.input`/`entry.output`/`entry.cache_read`/`entry.cache_write`/
 * `entry.cache_write_1h`/`entry.tokens` — never a nested `entry.tokens`
 * object; the shipped JSON Schema
 * puts these six fields directly on the dispatch entry). All six absent
 * or explicitly `null` means "not measured yet" and is always accepted — the
 * report principle that an unmeasured split stays an honest `null`, never a
 * guess.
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
 * carry — `role`/`kind`/`model`/`agent_id`/`session_id` plus the six FLAT
 * token-split fields. `seq` is deliberately excluded: it is this module's
 * own auto-assigned invariant (`report-append-dispatch.cjs`), never a
 * caller input. `started`/`ended` are ALSO excluded here (#349): both are
 * stamped by `nowIso()` below, from this server's own clock, at the moment
 * `report_append_dispatch`/`report_patch_dispatch` is actually called —
 * never a value a caller composes and passes in. See `nowIso()`'s own
 * header for why the ability to pass either by hand was removed outright
 * rather than kept as an option.
 *
 * `session_id` STAYS on this list (agent-core Task #613, superseding #551's
 * "the caller supplies both" design) purely so a caller that still passes
 * one — including every consumer whose own vendored instructions have not
 * caught up yet — is never refused for an unrecognized key. The value
 * itself is IGNORED: `buildDispatchEntry` below derives the persisted
 * `session_id` from this server's own process environment
 * (`session-id.cjs`), never from `entry.session_id`. See that function's
 * own header, and `session-id.cjs`'s header, for the full decision record
 * (#612's measured defect: a harness-shaped value the Architect typed by
 * hand silently broke the close-time token-split resolver's agent-scoped
 * steps).
 *
 * `agent_id` (agent-core Task #551, Issue #537's own "record it, don't
 * reconstruct it" half) stays genuine caller input — the sub-session
 * spawn/resume call returns it, and this server has no way to derive it
 * itself. See `validateDispatchEntry`'s own header for why it is
 * REQUIRED at append time, never merely accepted.
 */
// `mergeOnly` (agent-core Task #703): optional boolean marking a rework round that only merged the default
// branch into the Task branch — recorded and timed like any other, but never counted against the rework cap
// (tools/lib/rework-cap.cjs's header states the whole rule).
const DISPATCH_ENTRY_INPUT_FIELDS = ['role', 'kind', 'model', 'agent_id', 'session_id', 'mergeOnly'].concat(TOKEN_FIELDS);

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
 * Stamps a window's `ended` from the server clock for an entry that started
 * at `started` (Task #869, REP-DISP-23/24). When that clock reads EARLIER than
 * `started` it stepped backward between the two stamps: `ended` is stored as
 * `started` and the measured step (ms) is returned as `clockStepBackMs`.
 * An unparseable `started` is passed through unchanged so the order check
 * still refuses it (REP-DISP-25: no other violation is tolerated).
 */
function stampEnded(started) {
  const ended = nowIso();
  const startedMs = Date.parse(started);
  const endedMs = Date.parse(ended);
  if (!Number.isNaN(startedMs) && endedMs < startedMs) {
    return { ended: started, clockStepBackMs: startedMs - endedMs };
  }
  return { ended, clockStepBackMs: null };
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
        'the two calls, not that a caller supplied a bad value (neither tool accepts one).',
      { started, ended },
    );
  }
  return ok('dispatch-window-order', {});
}

/**
 * Validates one `dispatches[]` entry's CALLER-SUPPLIED input, as
 * `report_append_dispatch` receives it: `role`/`kind`/`model`/`agent_id`
 * (all required) plus the six FLAT token-split fields (`input`/`output`/
 * `cache_read`/`cache_write`/`cache_write_1h`/`tokens`, sitting directly on
 * `entry` — never nested). `started`/`ended` are NOT part of this input at
 * all (#349, see `nowIso()`'s own decision record above) — `seq` never was
 * either. A caller supplying either is refused the same way any other stray
 * key is, below.
 *
 * `session_id` is DELIBERATELY ABSENT from this function's own required/
 * validated set (agent-core Task #613, superseding #551's "the caller
 * supplies both" design — see `session-id.cjs`'s own header for the full
 * decision record, and `DISPATCH_ENTRY_INPUT_FIELDS`'s own comment above for
 * why the key still passes the unknown-key check below without being
 * checked for presence or non-emptiness here). A caller that still supplies
 * one — omitted, empty, or a genuine value — is never refused over it; the
 * value itself is simply never read by this function, and is ignored later
 * at `buildDispatchEntry` time in favor of this server's own
 * `CLAUDE_CODE_SESSION_ID`.
 *
 * `agent_id` (agent-core Task #551) is REQUIRED, not merely accepted — the
 * Task's own explicit demand: "an optional field is one forgetful session
 * away from reproducing exactly the state Issue #537 exists to remove, and
 * it would fail silently the same way". It is ADDITIVE and OPTIONAL on the
 * DOCUMENT (a report finalized before this field existed, or any report
 * read back via `report_get`, legitimately carries none at all — see the
 * shipped JSON Schema, which does not add it to `dispatches[].items.
 * required`) while being MANDATORY on this WRITE PATH going forward — the
 * same two-facts-stated-together shape used
 * for `closeDelayed`/`dispatchesUnavailable`/
 * `loc_unmeasured_reason`.
 *
 * **REQUIRED AT TWO LAYERS, WITH DIFFERENT PRECEDENCE — stated precisely
 * because the two do not agree with each other, and a reader must not
 * assume they do.** `agent_id` is ALSO listed in `report_append_dispatch`'s
 * own `inputSchema.entry.required` array, alongside `role`/`kind`/`model`,
 * which were already required there before Task #551. For any call made
 * through the real "tools/call" transport (`server.cjs`), `schema-
 * validate.cjs` checks a schema's own `required` array's PRESENCE for every
 * listed key, in one pass, BEFORE it ever descends into `properties` to
 * check one field's SHAPE — so a call omitting `agent_id` is refused "is
 * required but missing" at that transport layer, before `entry.model`'s own
 * shape (a bogus nested key or not) is ever inspected, exactly as an
 * omitted `role`/`kind`/`model` already was, before Task #551 existed. This
 * function's OWN hand-coded check below (see its own inline comment) is
 * checked LAST relative to the OTHER hand-coded rules in this same function
 * — but that ordering only governs what actually REACHES this function: a
 * value present but an EMPTY STRING (JSON Schema's `required` keyword tests
 * key presence only, never non-emptiness, so an empty string passes it) and
 * a call that invokes this function directly, bypassing the transport's own
 * schema check entirely (every table-driven test in this project's own
 * `tests/` does exactly that). An entirely OMITTED `agent_id` on a call
 * that actually goes through the transport never reaches this function's
 * own ordering at all — it is refused earlier, the same way an omitted
 * `role` always was. **The honest limit, stated here rather than left for a
 * reader to assume away:** one `agent_id` serves EVERY round of a resumed
 * sub-session, so the id alone can never separate this entry's own `seq`
 * from a sibling round sharing the same `agent_id` — what identifies a
 * round is the pair (`agent_id`, chronological order), which the resolver
 * reconstructs from `dispatches[]`'s own append order (`tools/lib/token-
 * split-resolve.cjs`'s own "Step 0"), not from this field alone; the server-
 * derived `session_id` (persisted alongside it) is what the harness itself
 * shards a sub-agent's own transcript by, together with `agent_id`
 * (`<project-dir>/<session-id>/subagents/agent-<agentId>.jsonl`) — see
 * `token-split-resolve.cjs`'s own header for the full join-key reasoning,
 * unaffected by who supplies the value.
 *
 * Refuses an unknown/forbidden key on `entry` outright (#302 fold-in, MR
 * !331 round 2, unchanged by #349 other than the shrunk allow-list) — this
 * hand-coded check is ALSO run by `server.cjs`'s own generic `inputSchema`
 * check before this function is ever reached, for any call that goes
 * through the real "tools/call" transport (#304: `additionalProperties:
 * false` on `report_append_dispatch`'s own schema IS enforced there now,
 * unconditionally, not merely documentation — see `validateDispatchEntry`'s
 * own header, "REQUIRED AT TWO LAYERS", for the fuller account of what that
 * transport-level check does and does not cover). This function's own copy
 * stays as defense in depth for a caller that reaches the handler directly,
 * bypassing that transport (this project's own tests do exactly that) — a
 * silent drop here would read as success to such a caller, which is
 * strictly worse than an error.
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
        '"started"/"ended" are never caller input: this server stamps both itself, from its own clock.',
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
  if (entry.mergeOnly !== undefined && entry.mergeOnly !== null) {
    if (entry.mergeOnly !== true) {
      return refuse('dispatch-merge-only', '"mergeOnly", when given, must be the boolean true (omit it for an ordinary round)', {
        mergeOnly: entry.mergeOnly,
      });
    }
    if (entry.kind !== 'rework') {
      return refuse(
        'dispatch-merge-only',
        '"mergeOnly": true is only meaningful on a "rework" round (a resumed session that only merges the default branch); an "initial" round is never merge-only',
        { kind: entry.kind },
      );
    }
  }
  const modelResult = validateModel(entry.model);
  if (!modelResult.ok) return modelResult;

  const tokenResult = validateTokenSplit(entry);
  if (!tokenResult.ok) return tokenResult;

  // #551: REQUIRED at append time — see this function's own header, "REQUIRED
  // AT TWO LAYERS", for why an optional field was rejected outright AND for
  // the precise scope of the claim that follows. Checked LAST among THIS
  // function's own hand-coded rules, so an entry that reaches this point
  // and is ALSO wrong one of the ways above (bad model, partial split, a
  // stray key) is still refused for THAT more specific reason first. This
  // does NOT mean an entirely OMITTED agent_id ever reaches this point on a
  // real call — report_append_dispatch's own inputSchema already requires
  // it, and that transport-level presence check runs BEFORE this function
  // at all; what actually reaches here and is checked last is an
  // EMPTY-STRING value, or any caller invoking this function directly.
  //
  // #613: `session_id` is DELIBERATELY NOT checked here at all any more —
  // it is no longer caller input to validate. A caller-supplied value
  // (present, empty, or absent) passes through untouched; `buildDispatchEntry`
  // below is the only place `session_id` is ever produced for persistence,
  // and it ignores `entry.session_id` entirely in favor of this server's own
  // derived value (`session-id.cjs`).
  const agentIdResult = validateNonEmptyString('dispatch-entry-agent-id', entry.agent_id, 'entry.agent_id');
  if (!agentIdResult.ok) return agentIdResult;

  return ok('dispatch-entry', { entry });
}

/**
 * Validates a `report_patch_dispatch` PATCH payload — the second beat of
 * the two-beat scheme (#302 gap 1). Deliberately narrow,
 * per #302's own "do not widen the tool family" instruction: the only
 * things a patch may ever touch are `close` (a boolean REQUEST to close the
 * window — never the timestamp itself, #349), `closeDelayed` (#485, see
 * below) and the six FLAT token-split fields (the measured split, merged in
 * later) — never `role`/`kind`/`model`/`started`/`ended`/`seq`, which stay
 * exactly as `report_append_dispatch` first recorded them live, or (for
 * `ended`) are stamped by `report-patch-dispatch.cjs`'s own handler via
 * `nowIso()`, never by this validator. A patch that would touch neither
 * `close` nor a token split is refused outright — there is nothing for it to
 * do, and an accidental no-op call must not read as a successful edit.
 *
 * `closeDelayed` (#485, superseding #484's narrower `outageDelayed` string —
 * the narrower spelling did not
 * survive contact: the very Task that shipped it produced, on its OWN
 * report, an inflated window with no outage at all behind it, only the
 * Architect being busy on a sibling Task) is the marker the Architect's own
 * decision on #485 settled on: `started`/`ended` stay permanently
 * uncorrectable (#349's guarantee is PRESERVED, never reopened — this is NOT
 * a caller-supplied timestamp), but a close that was itself delayed for ANY
 * reason — so the honestly server-stamped `ended` measures the delay, not
 * actual work — is made READABLE AS UNRELIABLE rather than editable, no
 * matter which of the causes below actually produced it. Modeled on TWO
 * existing shapes at once, deliberately, the same way #484's narrower
 * version was: the marker is ADDITIVE and OPTIONAL on the dispatch entry,
 * the same shape `sweepOpenDispatchWindows`'s own `autoClosed: true` already
 * uses (a fact about HOW the window closed, never a duration itself, absent
 * unless it actually applies); and it is CALLER-ASSERTED, never inferred by
 * this server (which has no independent way to know why a close was late,
 * so nothing can check the cause mechanically), the same shape
 * `validateTokenSplitPresence`'s own `tokensUnavailable` escape already uses
 * (#479) — never silent, and visible in the report as the caller's own
 * stated account, not a bare boolean flag.
 *
 * Unlike #484's plain reason string, `closeDelayed` is an OBJECT naming the
 * CAUSE from a closed set (`cause`, one of `CLOSE_DELAYED_CAUSES` below) plus
 * a mandatory non-empty `reason` giving the specifics — the same
 * `{value, ...}` shape `validateOutcome`'s own `outcome` argument already
 * uses, reused rather than inventing a second style for "a small closed-enum
 * fact plus supporting free text" on this same schema. A marker that only
 * ever recorded ONE of the two known causes (the #484 shape) is worse than
 * one that names the class, because a reader learns to treat its absence as
 * "the duration is fine" — exactly the wrong inference once a second cause
 * (the orchestrator itself running late, not a channel outage) is known to
 * produce the identical corruption. Accepted ONLY together with `close:
 * true` in the SAME call: the only time an operator actually learns a close
 * was late is exactly when they can finally call this tool again to close
 * the window, so there is no legitimate standalone use, and requiring it
 * here rather than in a separate still-narrower tool avoids widening this
 * already-narrow family further.
 */
// DERIVED from the shipped schema file (#486), never a second hand-written
// mirror of it — see
// BASE_SCHEMA.properties.dispatches.items.properties.closeDelayed.
const CLOSE_DELAYED_SCHEMA = BASE_SCHEMA.properties.dispatches.items.properties.closeDelayed;
const CLOSE_DELAYED_CAUSES = CLOSE_DELAYED_SCHEMA.properties.cause.enum;
const CLOSE_DELAYED_KEYS = Object.keys(CLOSE_DELAYED_SCHEMA.properties);
const DISPATCH_PATCH_FIELDS = ['close', 'closeDelayed'].concat(TOKEN_FIELDS);

/**
 * Validates an already-present `closeDelayed` object on a
 * `report_patch_dispatch` patch. The STRUCTURAL half — object shape, the
 * `cause`/`reason` key set, `cause` against `CLOSE_DELAYED_CAUSES`, `reason`'s
 * own type/`minLength` — is validated generically against
 * `CLOSE_DELAYED_SCHEMA` (#486: derived from the shipped schema file, never a
 * second hand-written mirror of it). ONE THING the schema dialect genuinely
 * cannot express stays hand-coded on top: `minLength: 1` only refuses a
 * literal empty string, never a whitespace-only one — `reason` is the
 * caller's own forensic account (mandatory even for `channel-outage`/
 * `orchestrator-delay` so the marker stays useful, not merely a bucket
 * label), so a bare `" "` must still refuse the same way an omitted reason
 * would, exactly as `validateNonEmptyString` already treats every other
 * required-answer field on this schema.
 */
function validateCloseDelayed(closeDelayed) {
  const shapeErr = schemaValidateValue(closeDelayed, CLOSE_DELAYED_SCHEMA, 'closeDelayed', resolveRef);
  if (shapeErr) {
    return refuse('dispatch-patch-close-delayed', `"${shapeErr.path}" ${shapeErr.message}`, { closeDelayed });
  }
  const reasonCheck = validateNonEmptyString('dispatch-patch-close-delayed-reason', closeDelayed.reason, 'closeDelayed.reason');
  if (!reasonCheck.ok) return reasonCheck;
  return ok('dispatch-patch-close-delayed', { closeDelayed });
}

function validateDispatchPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return refuse('dispatch-patch', 'patch must be an object', { patch });
  }
  // `inputSchema.additionalProperties: false` on the tool's own schema IS
  // enforced — server.cjs validates every tool call's arguments against that
  // schema, unconditionally, before the handler ever runs (#304; MR !331
  // review round 1 predates that fix, back when this really was
  // documentation only). This function's own copy of the check is a SECOND
  // line, reached only by a caller that invokes it directly, bypassing that
  // transport entirely (this project's own tests do exactly that). A
  // forbidden key (role/kind/model/started/ended/seq — "ended" specifically
  // since #349: this validator refuses it exactly like any other stray key,
  // since the ONLY way to close a window is now the boolean "close" request,
  // never a caller-supplied timestamp) is refused HERE too, mirroring
  // report-finalize.cjs's own `fields`/`MINED_FIELDS` unknown-key check
  // rather than inventing a second style — a silent drop here would read as
  // success to a caller that reached this function directly, which is
  // strictly worse than an error.
  const unknown = Object.keys(patch).filter((k) => !DISPATCH_PATCH_FIELDS.includes(k));
  if (unknown.length > 0) {
    return refuse(
      'dispatch-patch-unknown-field',
      `patch carries unrecognized/forbidden key(s) ${JSON.stringify(unknown)} — a patch may only ever touch ${JSON.stringify(DISPATCH_PATCH_FIELDS)}. ` +
        '"ended" is never caller input: pass "close: true" to request the window be closed — this server stamps ' +
        'the actual timestamp itself, from its own clock.',
      { unknown, allowed: DISPATCH_PATCH_FIELDS },
    );
  }
  const hasClose = patch.close === true;
  if (patch.close !== undefined && typeof patch.close !== 'boolean') {
    return refuse('dispatch-patch-close-type', '"close" must be a boolean when given', { patch });
  }

  // #485 (superseding #484's narrower "outageDelayed"): "closeDelayed" is a
  // caller-asserted claim about CIRCUMSTANCE (why this close is late, and of
  // what CAUSE), never a timestamp — it never touches "started"/"ended"
  // themselves, which stay exactly as server-stamped. `null`/`undefined`
  // both mean "not supplied", the same convention `report-finalize.cjs`'s
  // own `tokensUnavailable` argument already uses.
  const hasCloseDelayed = patch.closeDelayed !== undefined && patch.closeDelayed !== null;
  if (hasCloseDelayed) {
    if (!hasClose) {
      return refuse(
        'dispatch-patch-close-delayed-requires-close',
        '"closeDelayed" may only be supplied together with "close: true" — it records why THIS close call was ' +
          'delayed, never a standalone fact about an entry that is not being closed right now',
        { patch },
      );
    }
    const closeDelayedCheck = validateCloseDelayed(patch.closeDelayed);
    if (!closeDelayedCheck.ok) return closeDelayedCheck;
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
 *
 * `closeDelayed` (#485, superseding #484's `outageDelayed`), when present on
 * an ALREADY-VALIDATED patch (so `patch.close === true` is already
 * guaranteed — see `validateDispatchPatch`), is copied onto the entry
 * verbatim, alongside `ended`. It is never written when absent — like
 * `autoClosed`, the field stays entirely off an entry it does not apply to,
 * rather than persisting as an explicit `null`.
 */
function applyDispatchPatch(entry, patch, endedValue, clockStepBackMs) {
  const out = Object.assign({}, entry);
  if (patch.close === true) {
    out.ended = endedValue;
    if (typeof clockStepBackMs === 'number' && clockStepBackMs > 0) out.clockStepBackMs = clockStepBackMs;
    if (patch.closeDelayed !== undefined && patch.closeDelayed !== null) {
      out.closeDelayed = patch.closeDelayed;
    }
  }
  const tokenFieldsPresent = TOKEN_FIELDS.every((f) => patch[f] !== null && patch[f] !== undefined);
  if (tokenFieldsPresent) {
    for (const f of TOKEN_FIELDS) out[f] = patch[f];
  }
  return out;
}

/**
 * `timeLogged`/`timeLoggedPending` — the per-entry, TWO-PHASE idempotency
 * lock agent-core Task #603 (rework r2) adds so `handoff-signal.cjs`'s own
 * `add_spent_time` POST is never sent twice for the SAME `dispatches[]`
 * window, even across a crash. A single "did we already write the marker"
 * check is not enough on its own: it cannot tell "this window was never
 * POSTed" apart from "the POST landed and only the marker write failed" —
 * both look identical (unmarked) to a later signal, which would then
 * unconditionally re-POST, double-billing the window the marker exists to
 * protect (the exact defect rework r2 found in the single-phase design).
 *
 * THE FIX: candidacy is decided by TWO independent facts, not one.
 *   1. `lockDispatchEntryTimeLogPending` writes `timeLoggedPending`
 *      (`{seconds, at}`) BEFORE `handoff-signal.cjs` ever calls
 *      `add_spent_time` — a RESERVATION, not evidence of a completed POST.
 *      Because this write happens strictly before the POST, ITS OWN failure
 *      is always safe: nothing external has happened yet, so the entry is
 *      untouched and a later signal retries it exactly as if this call
 *      never ran.
 *   2. Once the lock is durably persisted, `handoff-signal.cjs` POSTs.
 *      `markDispatchEntryTimeLogged` then PROMOTES the lock to the final
 *      `timeLogged` marker (same `{seconds, at}` shape, `timeLoggedPending`
 *      removed) — a SEPARATE, later persist call. If THIS one fails, the
 *      entry is left carrying `timeLoggedPending` with no `timeLogged`:
 *      `isDispatchEntryTimeLogPending` lets a later signal recognize this
 *      exact state and skip straight to retrying the PROMOTION alone
 *      (`markDispatchEntryTimeLogged` again, with the pending record's own
 *      already-known `seconds`) — never a second `add_spent_time` call.
 *
 * THE ONE CRASH INSTANT THIS CANNOT RESOLVE (stated plainly, per Task #603's
 * own "every ordering has one" requirement): the lock is written, then the
 * POST is attempted and THROWS — `handoff-signal.cjs` knows, in that same
 * call, that nothing landed, and its own best-effort `clearDispatchEntryTime
 * LogPending` immediately tries to revert the lock so the window is cleanly
 * retryable again. If THAT revert ALSO fails (a second, independent
 * failure), the entry is left "locked" with no proof either way. A LATER
 * signal, seeing `timeLoggedPending` with no `timeLogged`, does the only
 * thing it can safely do: promote it, recording `seconds` as logged WITHOUT
 * ever POSTing again. In this narrow, double-failure case that promotion is
 * a false positive — the report's own bookkeeping claims a window as timed
 * that GitLab was never actually billed for. This is a DELIBERATE, ACCEPTED
 * trade-off: it never inflates GitLab's own real `total_time_spent` (no
 * second POST is EVER sent for an already-locked window, by construction —
 * the hard constraint Task #603 names), it only risks the report's own
 * local record reading slightly ahead of GitLab's real ledger, in a case
 * that requires two independent write failures back to back to reach.
 * Failing toward this direction — never toward a silent double real charge
 * — is the explicit choice Task #603's own rework r2 requires.
 *
 * Neither function ever calls GitLab itself — TWO callers sequence lock /
 * POST / promote (or revert) and persist each step via `report-persist.cjs`'s
 * `persistReport`: `handoff-signal.cjs` (the original, #568/#603, one
 * role's own signal backfilling its own past windows) and, since agent-core
 * Task #604, `tools/lib/close-time-backfill.cjs` (report_finalize's own
 * close-time backfill, any role, under the Architect's identity). Both
 * reuse these exact functions rather than each keeping its own copy — see
 * `close-time-backfill.cjs`'s own header for why a second mechanism was
 * deliberately not invented.
 */
function isDispatchEntryTimeLogged(entry) {
  return Boolean(entry && entry.timeLogged && typeof entry.timeLogged === 'object');
}

function isDispatchEntryTimeLogPending(entry) {
  return Boolean(entry && entry.timeLoggedPending && typeof entry.timeLoggedPending === 'object');
}

/** Writes the pre-POST reservation — see this block's own header, step 1. */
function lockDispatchEntryTimeLogPending(entry, seconds) {
  return Object.assign({}, entry, { timeLoggedPending: { seconds, at: nowIso() } });
}

/**
 * Best-effort revert of the reservation, called ONLY when `handoff-signal.cjs`
 * itself just caught the `add_spent_time` POST failing — see this block's
 * own header for why this is the one place a genuinely unresolvable crash
 * instant remains when this revert ALSO fails.
 */
function clearDispatchEntryTimeLogPending(entry) {
  const out = Object.assign({}, entry);
  delete out.timeLoggedPending;
  return out;
}

/**
 * Promotes a locked entry to the final marker — see this block's own header,
 * step 2. Always removes `timeLoggedPending`, whether or not it was present
 * (a fresh entry that skipped the lock phase entirely is never produced by
 * `handoff-signal.cjs`, but this stays correct either way).
 */
function markDispatchEntryTimeLogged(entry, seconds) {
  const out = Object.assign({}, entry, { timeLogged: { seconds, at: nowIso() } });
  delete out.timeLoggedPending;
  return out;
}

/**
 * `timeLogAttemptFailed` — a THIRD, independent per-entry marker (agent-core
 * Task #610 rework round 3), orthogonal to `timeLogged`/`timeLoggedPending`
 * above. It records a measured fact the Architect learned from the
 * signalling role's own `handoff_signal` result: this window's own label
 * landed, but the `add_spent_time` POST that call ALSO attempted for it
 * failed — the "shortfall" case closed by reverting `handoff-signal.cjs`'s
 * own call order back to label-first (see that file's own header). Written
 * ONLY by `handoff_accept`, via `tools/lib/logged-windows.cjs`'s own
 * `failedWindows` argument, from the same role-reported result the
 * "logged" marker already comes from — never by the role itself, which
 * owns no write to this note at all.
 *
 * WHY THIS EXISTS: without it, `close-time-backfill.cjs`'s own
 * `resource_label_events` reconciliation (and `handoff-signal.cjs`'s
 * identical check over its own backfill candidates) cannot tell "a label
 * event landed here because the round billed itself successfully" apart
 * from "a label event landed here, but its own billing attempt failed" —
 * both leave an unmarked window with a real label-add event inside its own
 * `[started, ended]` span. Left unresolved, that ambiguity would make the
 * conservative "assume already billed, leave unconfirmed" heuristic those
 * two callers already apply PERMANENTLY skip a window GitLab was never
 * actually billed for — a real, silent loss, not merely an under-count
 * this design otherwise accepts on purpose. This marker breaks the tie: a
 * candidate carrying it is proof, not a guess, that no bill ever landed for
 * it, so both callers bypass their own label-event check for it and treat
 * it as a genuine, fresh backfill candidate instead.
 *
 * NEVER exclusionary: unlike `timeLogged`/`timeLoggedPending`, a candidate
 * filter never drops an entry for carrying only this marker — it still
 * needs billing. Not expected to coexist with `timeLogged` in practice (a
 * window that is later genuinely billed has no further reason to carry
 * this), but nothing in the schema forbids it, and no code path treats the
 * combination as an error.
 */
function isDispatchEntryTimeLogAttemptFailed(entry) {
  return Boolean(entry && entry.timeLogAttemptFailed && typeof entry.timeLogAttemptFailed === 'object');
}

/** Writes the marker described just above — see that block for the full design record. */
function markDispatchEntryTimeLogAttemptFailed(entry, reason) {
  return Object.assign({}, entry, { timeLogAttemptFailed: { at: nowIso(), reason: String(reason || '') } });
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
 * answer). Once `draft` flips to `false`, `report_patch_dispatch`
 * refuses forever on an already-finalized report, so an entry left open
 * past that point could never be closed again; #352's answer is for
 * `report_finalize` to close it itself, right here, rather than refuse and
 * push the problem back onto an operator who may not be able to act on it
 * at all (a crashed session leaves nothing to re-dispatch and re-close).
 *
 * DIAGNOSTIC, NOT ROUTINE, GOING FORWARD (agent-core Task #569). Before
 * Task #569, a Task simply moving through its ordinary review/QA rounds
 * could still reach `report_finalize` with an entry this function has to
 * sweep — round-boundary auto-close only ever fired on the NEXT round's own
 * opening, never on the LAST one, so a Task's own final dispatch window was
 * routinely left for this sweep to bound. Since Task #569, `handoff-
 * accept.cjs` itself resolves the real `handoff::done` signal instant and
 * hands it to `autoCloseOpenWindowsForNewRound` at accept time — see that
 * file's own header — so an entry STILL reaching this sweep, on a report
 * finalized after this Task, means the ordinary accept path never ran for
 * it at all (a Task closed via `outcome`/absorbed with no execution round,
 * a crashed session, or a genuinely unreadable label-events feed) rather
 * than the routine "nothing left to bound against" case this function was
 * originally written for. `tools/lib/window-usability.cjs`'s own header
 * carries the full re-derived account of what a mining consumer must still
 * treat as unusable.
 *
 * UPPER BOUND, NOT ZERO-LENGTH (agent-core Task #558, absorbing #556 —
 * superseding this function's OWN former "ended = entry.started" answer).
 * Under #558's design, a round's boundary is normally either the NEXT
 * status transition (which now REQUIRES a declaration — see
 * `tools/lib/round-boundary.cjs`) or another `report_append_dispatch` call
 * for the SAME stage (`autoCloseOpenWindowsForNewRound` below, which THIS
 * finalize-time sweep is deliberately NOT the same function as — that one
 * runs when a REAL next round is known to exist; this one runs precisely
 * because none ever did). By the time `report_finalize` ever reaches this
 * sweep, there is no next round left to bound the window against, so the
 * only honest thing left to write is an UPPER bound: `ended = nowIso()`
 * (THIS call's own clock, #349's doctrine unchanged — never a
 * caller-supplied timestamp), marked `finalizeUpperBound: true` ALONGSIDE
 * the existing `autoClosed: true` — a NEW, DISTINCT flag, deliberately
 * never reusing the old "ended === started" shape to mean this: a reader
 * that already knows `autoClosed: true` used to mean "zero-length, nothing
 * to measure" must not silently reinterpret a real, non-zero elapsed time
 * as one, and `autoCloseOpenWindowsForNewRound`'s own OTHER shape (a real
 * `ended` because the NEXT round genuinely started then, `autoClosed: true`
 * WITHOUT `finalizeUpperBound`) must stay tellable apart from THIS one too.
 * `window-usability.cjs`'s `isUsableWindow`, `report-mining.cjs`'s
 * `mineReviewQaRounds` and this file's own `validateFinalizedCompleteness`
 * all key off `finalizeUpperBound` specifically, never off `autoClosed`
 * alone, for exactly this reason (see each one's own comment). A report
 * finalized BEFORE this Task keeps whatever it already carries — this is a
 * going-forward change to what NEW sweeps write, never a rewrite of stored
 * history (Task #558's own instruction): an old entry with `ended ===
 * started` and no `finalizeUpperBound` is still readable, by that exact
 * shape, as the legacy zero-length case.
 *
 * Returns a NEW `{dispatches, zeroedSeqs}` pair (the field NAME is kept
 * unchanged from #352 — every existing caller of `report_finalize`'s result
 * already reads it — even though the value is no longer literally zero;
 * `zeroedSeqs` now means "the seq(s) this sweep bounded", read that way by
 * every doc comment referencing it from here on). Like `applyDispatchPatch`,
 * this function never mutates the caller's array/entries in place before
 * the write it feeds actually succeeds.
 *
 * Deliberately schema-agnostic about every OTHER field on the entry: only
 * `ended`/`autoClosed`/`finalizeUpperBound` are written, and everything
 * else is carried across via `Object.assign` untouched — so a legacy-shaped
 * entry (`model` as a bare string rather than `{family,id}`, no
 * token-split keys present at all — the shape that predates the
 * `dispatches[]` token fields, see this file's own decision record above)
 * sweeps cleanly without being "upgraded" to the current shape as a side
 * effect of merely closing it.
 */
function sweepOpenDispatchWindows(report) {
  const dispatches = Array.isArray(report && report.dispatches) ? report.dispatches : [];
  const zeroedSeqs = [];
  const swept = dispatches.map((d) => {
    if (d.ended !== undefined && d.ended !== null) return d;
    zeroedSeqs.push(d.seq);
    const stamp = stampEnded(d.started);
    const out = Object.assign({}, d, { ended: stamp.ended, autoClosed: true, finalizeUpperBound: true });
    if (stamp.clockStepBackMs !== null) out.clockStepBackMs = stamp.clockStepBackMs;
    return out;
  });
  return { dispatches: swept, zeroedSeqs };
}

/**
 * Auto-closes every `dispatches[]` entry whose window is still open, BEFORE
 * a new round is about to be appended (agent-core Task #558, absorbing
 * #555). Under this design a round's boundary is either a status
 * transition (`tools/lib/round-boundary.cjs`) or another
 * `report_append_dispatch` call for the SAME stage — whichever one opens
 * the next round closes whatever the previous one left open, honestly.
 *
 * `endedOverride` (agent-core Task #569, optional — every existing caller
 * before this Task, and `report-append-dispatch.cjs`'s own call site, still
 * omit it and get EXACTLY the prior behaviour) — a caller-supplied `ended`
 * value used INSTEAD of this function's own `nowIso()`, when it parses as an
 * ISO8601 timestamp not earlier than the entry's own `started`. **This does
 * NOT reopen #349's guarantee that `ended` is never caller input**: the one
 * caller that ever actually passes a real value here is
 * `tools/lib/round-boundary.cjs`'s `openRound`, fed in turn by
 * `handoff-accept.cjs`'s own read of the Task's `resource_label_events`
 * feed — GitLab's OWN immutable record of the instant the `handoff::done`
 * signal actually landed, never a value any caller of THIS tool family
 * composes or types in (see `handoff-accept.cjs`'s own header for the full
 * account and why that read happens there, not scattered across every
 * call site that can close a window). An override that fails to parse, or
 * that would land before the entry's own `started`, is silently ignored
 * for THAT entry and this function falls back to `nowIso()` for it exactly
 * as before Task #569 — the genuinely-missing-signal case (no matching
 * label event was ever found, or the read itself failed) stays honestly
 * approximate rather than fabricating a value that cannot be trusted.
 *
 * A REAL MEASUREMENT, DELIBERATELY UNLIKE `sweepOpenDispatchWindows` ABOVE:
 * the previous round genuinely ended at the stamped `ended` (the signal
 * instant when `endedOverride` supplied it, the instant this call itself
 * ran otherwise), never backdated to `started` (that would be a false
 * zero-length window) and never left for `finalizeUpperBound` to mark as a
 * guess (there is nothing guessed here in the ordinary, `endedOverride`
 * case — see the module header's own restatement of `autoClosed`/
 * `finalizeUpperBound` as diagnostic, post-#569, rather than routine). The
 * marker is `autoClosed: true` alone (the same boolean
 * `sweepOpenDispatchWindows` already uses — "closed automatically, not via
 * an explicit `report_patch_dispatch` call", never a duration itself),
 * WITHOUT `finalizeUpperBound`: a reader distinguishes the two auto-close
 * shapes exactly that way — `autoClosed && !finalizeUpperBound` is a real,
 * measured close (this function, or an ordinary `report_patch_dispatch
 * close:true`); `autoClosed && finalizeUpperBound` is a guess made because
 * there was no next round left to measure against
 * (`sweepOpenDispatchWindows`).
 *
 * Returns a NEW `{dispatches, closedSeqs}` pair — never mutates the
 * caller's array/entries in place, same discipline as every sibling
 * function in this module. `closedSeqs` is `[]` in the ordinary,
 * disciplined case (the previous round was already closed by an explicit
 * `report_patch_dispatch` call before the next one opened) — this function
 * is a safety net, not the primary closing mechanism, which stays
 * `report_patch_dispatch`'s own job unchanged.
 */
function autoCloseOpenWindowsForNewRound(dispatches, endedOverride) {
  const list = Array.isArray(dispatches) ? dispatches : [];
  const closedSeqs = [];
  const overrideMs = typeof endedOverride === 'string' ? Date.parse(endedOverride) : NaN;
  const overrideUsable = typeof endedOverride === 'string' && endedOverride.trim() !== '' && !Number.isNaN(overrideMs);
  const closed = list.map((d) => {
    if (d.ended !== undefined && d.ended !== null) return d;
    closedSeqs.push(d.seq);
    const startedMs = Date.parse(d.started);
    const canUseOverride = overrideUsable && !Number.isNaN(startedMs) && overrideMs >= startedMs;
    if (canUseOverride) return Object.assign({}, d, { ended: endedOverride, autoClosed: true });
    const stamp = stampEnded(d.started);
    const out = Object.assign({}, d, { ended: stamp.ended, autoClosed: true });
    if (stamp.clockStepBackMs !== null) out.clockStepBackMs = stamp.clockStepBackMs;
    return out;
  });
  return { dispatches: closed, closedSeqs };
}

/**
 * True when `d` (a `dispatches[]` entry) carries a GUESSED bound rather than
 * a measured one — the ONE shared predicate `tools/lib/window-usability.cjs`'s
 * `isUsableWindow`, this file's own `validateFinalizedCompleteness`
 * (`hasLiveDispatchFor`), and `tools/lib/report-mining.cjs`'s
 * `mineReviewQaRounds` must ALL agree on (agent-core Task #558 rework r1,
 * Reviewer-caught: two of the three had their own independent copy of this
 * test, and drifted apart from the third in the SAME commit that introduced
 * `finalizeUpperBound` — `mineReviewQaRounds`/`hasLiveDispatchFor` moved to
 * `finalizeUpperBound !== true` and silently dropped the legacy shape,
 * reinterpreting an already-finalized report's stored history, exactly the
 * one thing Task #558 explicitly forbade doing). Every caller of this
 * predicate MUST call this function rather than re-deriving the check
 * inline — the exact discipline `window-usability.cjs`'s own header already
 * states for ITS callers, extended here to cover this function itself, so a
 * fourth copy can never drift apart from the other three the same way.
 *
 * Recognizes BOTH shapes a "this window was never actually measured, only
 * bounded" entry can carry:
 *   - `finalizeUpperBound: true` — the CURRENT shape, going forward: the
 *     window was still open at finalize time, closed with `report_finalize`'s
 *     own clock as an honest upper bound, never a real end (see
 *     `sweepOpenDispatchWindows`, above).
 *   - `autoClosed: true` with `ended === started` — the LEGACY shape, the
 *     ONLY one this schema could produce before `finalizeUpperBound`
 *     existed (this file's own former `sweepOpenDispatchWindows`, which
 *     wrote `ended = started` rather than `nowIso()`). **THIS ARM CAN NEVER
 *     BE DROPPED.** Those records are already finalized, already live on
 *     the tracker, and this project's own discipline for a schema change is
 *     "going forward only, never a rewrite of stored history" — the legacy
 *     shape is not migrated, not backfilled, and stays written exactly as
 *     it is, forever. Dropping this arm would silently REINTERPRET every
 *     one of those already-closed reports the instant a caller of this
 *     predicate started keying off `finalizeUpperBound` alone — precisely
 *     the regression this predicate exists to make impossible a second
 *     time.
 *
 * A window WITHOUT either shape (`started`/`ended` both present, no
 * `finalizeUpperBound`, and either no `autoClosed` at all or `autoClosed`
 * with `ended !== started`) is a REAL measurement, not a guessed bound —
 * this predicate returns `false` for it, whether the window was closed by
 * an explicit `report_patch_dispatch` call or by
 * `autoCloseOpenWindowsForNewRound` (the next round genuinely starting IS
 * this round's own real end, never a guess).
 */
function isGuessedBoundEntry(d) {
  if (!d) return false;
  if (d.finalizeUpperBound === true) return true;
  // Task #869 (REP-DISP-24): a clamped window's zero length is a clock-step
  // artifact, not a measurement.
  if (d.clockStepBackMs !== undefined && d.clockStepBackMs !== null) return true;
  if (d.autoClosed === true && d.ended === d.started) return true;
  return false;
}

/**
 * STILL USED, but no longer called directly by `report-finalize.cjs`'s OWN
 * finalize path (Task #540): `report_finalize` now resolves an unmeasured
 * dispatches[] entry's split itself, before this check would ever run
 * (`tools/lib/token-split-resolve.cjs`), and never refuses on the outcome —
 * it writes a machine-readable `tokensUnavailable` reason itself instead
 * (`tools/lib/token-split-reason.cjs`) when resolution genuinely comes up
 * empty. This function's OWN refusal behaviour still fires from
 * `validateFinalizedCompleteness` below — the ONE place it actually runs is
 * `item-close.cjs`'s own Task-arm close-time gate (`checkTaskReportGate`),
 * not `report-persist.cjs`'s `persistReport` (that chokepoint validates
 * SHAPE alone, never these hand-coded completeness rules — see
 * `report-persist.cjs`'s own header for why the split is deliberate). It
 * remains the schema-level safety net asserting the invariant Task #540's
 * own resolution step is SUPPOSED to guarantee (a non-empty `dispatches[]`
 * never closes with an entry all-null and no reason recorded), not the
 * primary mechanism enforcing it any more.
 *
 * PER-ENTRY, NOT PER-REPORT (Task #541, Issue #537's own measured finding).
 * Before this Task, the check collapsed the WHOLE `dispatches[]` array to
 * one boolean via `list.every(...)`: ONE measured entry silenced every
 * OTHER entry's silently-empty split, with no refusal, no reason and no
 * trace — `tooling/report-completeness-oracle.cjs`'s own header records the
 * measured cost (a 26-fold under-report: 3 reports the old per-report check
 * caught vs. 78 a real per-entry walk found, 15 of them exactly this
 * "mixed" shape, agent-core Task #509 the cleanest specimen: four
 * dispatches, one all-null, three measured, `tokensUnavailable: null`,
 * closed anyway). The fix checks EVERY entry independently and refuses the
 * instant even ONE remains unmeasured with no reason recorded, naming its
 * own `seq` — never again only "was the whole array all-null".
 *
 * Refuses a finalization whose `dispatches[]` is non-empty while ANY entry
 * carries an all-null token split and no reason is recorded (Task #479,
 * `#476`'s third and last Task, narrowed from "every entry" to "any entry"
 * by Task #541 — the one case the tool cannot mine the data for itself: the
 * split lives in a LOCAL Claude Code session transcript, and the MCP server
 * has no session awareness at all, see `tooling/mine-dispatch-tokens.cjs`'s
 * own header: the token fields are not part of
 * that live capture). The remaining half of the "the tool doesn't
 * let it close without the data" principle: it does not fetch the
 * measurement, but it refuses to let a Task close as if every dispatch had
 * been measured and one simply came back empty.
 *
 * Modeled deliberately on `sweepOpenDispatchWindows` just above — the SAME
 * "automatic, but never silent" shape, not merely a similar one: refusing
 * here IS the "automatic" half (a genuinely unmeasured split cannot silently
 * pass as though nothing were missing), and the one escape below is the
 * "never silent" half, exactly the way that function's own `autoClosed: true`
 * marker (rather than a bare, unmarked write) keeps its own auto-repair
 * visible after the fact.
 *
 * The escape: a non-empty `tokensUnavailable` reason string on the REPORT
 * itself — since Task #540 always one of `tools/lib/token-split-reason.cjs`'s
 * own closed-set values on a report `report_finalize` produced from that
 * Task onward, but this function does not itself enforce closed-set
 * membership (an older #479-era free-text value is accepted the same way,
 * unchanged, and is never rewritten by this Task — repairing an existing
 * finalized report is agent-core Task #545's own separate scope, never
 * this one's) — is accepted in place of a measured split for EVERY
 * still-unmeasured entry at once, never only the entry a caller happens to
 * name: genuinely unmeasurable data (a rotated-away transcript, a session
 * that crashed before any token accounting was ever written) must still be
 * closable. A caller can still lie about why the split is missing; they
 * cannot lie SILENTLY — the same trade `sweepOpenDispatchWindows`'s own
 * `autoClosed: true` marker already makes for an operator who forgot to
 * close a window before finalizing. `report_finalize` (Task #540) computes
 * this same reason UNCONDITIONALLY whenever any entry remains unmeasured
 * after its own journal/transcript resolution, so an honest close through
 * that path can never trip this refusal — closing does not get harder; the
 * gap this closes is a report that reached `draft: false` some OTHER way
 * (a pre-#540 finalize, or a direct data edit).
 *
 * Deliberately reads the token fields directly off whichever `dispatches[]`
 * array the caller passes in — `sweepOpenDispatchWindows` only ever writes
 * `ended`/`autoClosed`, never any of the six token fields, so calling this
 * before or after that sweep reads identical values either way; `report-
 * finalize.cjs` calls it before, alongside its other pre-mutation checks.
 * An EMPTY `dispatches[]` (a pure tracker chore, never dispatched to an
 * execution role, that never grew a branch to diff) has nothing to demand a
 * split for and is never refused here, `tokensUnavailable` or not — this
 * carve-out is UNCHANGED by Task #541.
 *
 * THE LEGACY SCALAR-ONLY DECISION (agent-core Task #550, Issue #537). A
 * `dispatches[]` entry can carry a non-null `tokens` grand total while all
 * five raw split fields stay null — `isLegacyScalarOnly()`,
 * `tools/lib/token-split-completeness.cjs`'s own shared predicate (read
 * that function's header for the population and why it can never be
 * recovered). Before this Task, this function's own "unmeasured" test —
 * ALL SIX fields null — read such an entry as measured, purely because
 * `tokens` itself was non-null: the gate passed it silently, while
 * `apply-measured-token-splits.cjs`'s own `isEntryUnmeasured` (the same
 * shape of test, independently written) could never annotate it either.
 * Simultaneously "good enough to close" and "impossible to explain" is not
 * a defensible resting state for either tool.
 *
 * The DECISION, made explicit here rather than left an accident of which
 * fields happen to be null: a legacy scalar-only entry is treated EXACTLY
 * like a fully-null one for this check — it counts as "unmeasured" and
 * needs the SAME `tokensUnavailable` reason before a report carrying it can
 * close. The alternative — refusing outright, unconditionally, whenever
 * this shape is present — was rejected: the 37 entries this shape is known
 * to describe today are all on ALREADY-CLOSED Tasks on two sibling
 * projects, and their `tokens` scalar can never grow a five-way split (no
 * surviving transcript to mine it from, Task #546's own measured finding);
 * a hard refusal would make any of those Tasks permanently unclosable if
 * ever reopened, for a gap nobody can ever fill. Requiring a RECORDED
 * REASON instead keeps the identical trade this function already makes for
 * a fully-unmeasured entry: a caller can still lie about why the split is
 * missing, but never lie silently, and the report stays honestly closable
 * either way.
 *
 * A genuinely partial split that is NEITHER all-null NOR legacy-scalar-only
 * (`tooling/report-completeness-oracle.cjs`'s own `entry-partial-other`
 * class) is deliberately NOT swept into this same rule — no such entry has
 * ever been observed on a real report (this project's own write-time
 * `validateTokenSplit` has refused a partial split outright since long
 * before this Task), and inventing a rule for a shape nobody has evidenced
 * would be exactly the kind of guess the report data principles
 * warn against. Widen this check again only once a real specimen exists.
 */
function validateTokenSplitPresence(dispatches, tokensUnavailable) {
  const list = Array.isArray(dispatches) ? dispatches : [];
  if (list.length === 0) {
    return ok('token-split-presence', {});
  }
  // #541: per ENTRY, never `list.every(...)` collapsed to one boolean — see
  // this function's own header for the measured cost of that shortcut.
  // #550: OR legacy-scalar-only — see this function's own header, "THE
  // LEGACY SCALAR-ONLY DECISION".
  const unmeasured = list.filter(
    (d) => TOKEN_FIELDS.every((f) => d[f] === null || d[f] === undefined) || isLegacyScalarOnly(d),
  );
  if (unmeasured.length === 0) {
    // Every entry already carries a measured split — the ordinary,
    // already-mined case.
    return ok('token-split-presence', {});
  }
  const reasonCheck = validateNonEmptyString('token-split-presence-reason', tokensUnavailable, 'tokensUnavailable');
  if (reasonCheck.ok) {
    // A recorded reason covers EVERY unmeasured entry at once, not only the
    // ones named in the refusal below — see this function's own header on
    // why this stays a single report-level field rather than a per-entry
    // one.
    return ok('token-split-presence', {});
  }
  const seqs = unmeasured.map((d) => d.seq);
  return refuse(
    'token-split-unmeasured',
    `dispatches[] carries ${unmeasured.length} unmeasured entr${unmeasured.length === 1 ? 'y' : 'ies'} (seq ` +
      `${JSON.stringify(seqs)}) with an all-null or legacy scalar-only token split and no "tokensUnavailable" ` +
      'reason recorded — one measured entry elsewhere in dispatches[] never exempts another that stayed silently ' +
      'empty or scalar-only (this covers the legacy scalar-only shape too). ' +
      'report_finalize resolves an unmeasured split itself and writes a machine-readable reason ' +
      '(tools/lib/token-split-reason.cjs) whenever it genuinely cannot — re-run it, or repair this report directly, ' +
      'before this Task can close',
    { seqs, unmeasuredCount: unmeasured.length },
  );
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
 * the known field set this schema defines — `role`/`kind`/`model`/`agent_id`/
 * `session_id` plus the six FLAT token fields — is ever read off the
 * caller's `entry`; the shipped JSON
 * Schema puts the token fields directly on the dispatch entry, never
 * nested under a `tokens` sub-object.
 *
 * `agent_id` (#551) is copied straight across, already known to be a
 * non-empty string by the time this function runs (`validateDispatchEntry`
 * already required it) — never defaulted or guessed here.
 *
 * `session_id` (#551, redesigned by agent-core Task #613) is NEVER read off
 * `entry` any more, regardless of what the caller supplied — `entry.session_id`
 * is IGNORED outright. This function derives it itself, from this server's
 * own process environment (`session-id.cjs`'s `deriveSessionId()`), the
 * ONLY place `session_id` is ever produced for persistence. `deriveSessionId()`
 * never throws: an absent/empty `CLAUDE_CODE_SESSION_ID` persists
 * `session_id: null`, honestly, rather than falling back to whatever a
 * caller happened to type — see `session-id.cjs`'s own header for why a
 * caller-supplied value can never be trusted (#612's measured defect) and
 * why this must never be a hard refusal in THIS repository (the server runs
 * from `tooling/`, one tag ahead of the vendored `.claude/` instructions a
 * role still reads).
 *
 * `started` (#349) is NEVER read off `entry` — there is no such input field
 * any more — it is stamped HERE, via `nowIso()`, at the moment this
 * function runs (the moment `report_append_dispatch`'s handler calls it,
 * itself the moment the MCP call was actually received). `ended` is always
 * persisted as `null` (window open): the #337 "manual/backfilled entry"
 * case that used to let a caller supply both together is retired by the
 * same decision — see `nowIso()`'s own header.
 *
 * `session_id_unavailable` (agent-core Task #613 rework round 1,
 * Reviewer-caught) is written ONLY when `deriveSessionId()` just returned
 * `null` — additive, present-and-`true` or absent entirely, the identical
 * "never `false`" shape `autoClosed` already uses, NEVER written on an
 * entry that got a real derived value. This is what lets
 * `tools/lib/token-split-resolve.cjs`'s Step 0/0.5 tell THIS entry's own
 * `session_id: null` (server attempted, genuinely unavailable — must defer,
 * never widen the search) apart from a pre-#551 entry that never carried
 * `session_id`/`agent_id` at all (the legitimate, unrelated permissive
 * case) — see that file's own header, "A SESSION_ID THIS SERVER COULD NOT
 * DERIVE MUST NEVER WIDEN STEP 0/0.5's OWN SEARCH", for the full account of
 * why the two must never be conflated.
 */
function buildDispatchEntry(seq, entry) {
  const tokenFields = normalizeTokenFields(entry);
  const derivedSession = deriveSessionId();
  const out = {
    seq,
    role: entry.role,
    kind: entry.kind,
    model: { family: entry.model.family, id: entry.model.id },
    agent_id: entry.agent_id,
    // #613: server-derived, never entry.session_id — see this function's
    // own header above.
    session_id: derivedSession.sessionId,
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
  // #613 rework round 1: see this function's own header, "session_id_unavailable" —
  // present ONLY when this call's own derivation genuinely found nothing.
  if (derivedSession.sessionId === null) out.session_id_unavailable = true;
  // #703: additive, present-and-true only (the same shape autoClosed uses); never written as false.
  if (entry.mergeOnly === true) out.mergeOnly = true;
  return out;
}

/**
 * The six mined fields `report_finalize`'s own `fields` argument may ever
 * carry. `report_finalize` MINES every one of these itself, directly from
 * GitLab (`tooling/mcp-gitlab/tools/lib/report-mining.cjs`'s own
 * `mineReportFields`) — a caller-supplied value for one of them is
 * validated against this same shape and then discarded, never written,
 * EXCEPT for the sub-fields `AUTHORED_SUBFIELDS` below declares. This
 * module itself stays agnostic to WHERE a value came from — mined, or, for
 * a consumer that has not vendored the mining code, still computed by
 * hand — it only ever validates the shape, never repairs or coerces it.
 * Kept here, not duplicated in `report-finalize.cjs`, so the tool's own
 * unknown-key check and this module's per-field validation read off one
 * list rather than two that can drift apart.
 */
const MINED_FIELDS = ['route', 'timing', 'review', 'qa', 'pipelines', 'code'];

/**
 * agent-core Issue #606 / Task #607 — the declared list of CALLER-AUTHORED
 * sub-fields: for each mined top-level field, the sub-key(s) a caller
 * writes at `report_finalize` and mining never overwrites. Before this
 * Task the set was `review.cap`/`qa.cap` alone, expressed nowhere as
 * data — only as `report-finalize.cjs`'s own bespoke `withCap()` helper,
 * applied by name to `review`/`qa` in that file's own `fieldsToApply`
 * assembly. `code.tests_added` joins the two here: `report-mining.cjs`'s
 * own `mineCode` never computes it at all (no portable, mechanical "test
 * method" definition exists across every stack this schema serves — see
 * that module's own header), so the caller is the ONLY source for it, yet
 * `report_finalize` used to rebuild the whole `code` object from mining and
 * discard whatever the caller had supplied for it, `tests_added` included
 * (the contradiction Issue #606 reported: the one field designated for the
 * caller to author was the one field the caller could not write). A fourth
 * such field, later, is a line added HERE, never a new special case in
 * handler code — see `mergeAuthoredSubfields`/`applyAuthoredSubfields`
 * below, and `report-finalize.cjs`'s own call site.
 *
 * Deliberately DISTINCT from `CARRY_FORWARD_MERGE_KEYS`/
 * `mergePreservingOmittedKeys` above (#528), which this module already had
 * before this Task: those two exist for `report_correct_mined_fields`
 * alone — a POST-finalize REPAIR path that must not silently drop
 * `code.tests_added` when a correction supplies a partial `code` object.
 * This declaration is for `report_finalize` itself — the AUTHORING path, at
 * first-write time. The two answer different questions and are kept apart
 * on purpose: fixing one was never a fix for the other, which is the whole
 * premise of Issue #606 (a correction path existed; an authoring path did
 * not).
 */
const AUTHORED_SUBFIELDS = {
  review: ['cap'],
  qa: ['cap'],
  code: ['tests_added'],
};

/**
 * Merges the caller-authored sub-fields `AUTHORED_SUBFIELDS` declares for
 * `sectionKey` onto a freshly-mined section, leaving every other mined
 * sub-field untouched and discarding every OTHER caller-supplied sub-key —
 * `report_finalize`'s own documented behaviour, unchanged by this Task.
 * `minedSection` passes through UNCHANGED when it is falsy: a role never
 * dispatched (`review`/`qa` staying `null`) is not a section to merge
 * anything onto, the same "null stays null" rule the old `withCap()`
 * enforced.
 */
function mergeAuthoredSubfields(sectionKey, minedSection, callerSection) {
  if (!minedSection) return minedSection;
  const names = AUTHORED_SUBFIELDS[sectionKey];
  if (!names || names.length === 0) return minedSection;
  const merged = Object.assign({}, minedSection);
  for (const name of names) {
    if (callerSection && typeof callerSection === 'object' && Object.prototype.hasOwnProperty.call(callerSection, name)) {
      merged[name] = callerSection[name];
    }
  }
  return merged;
}

/**
 * Applies `mergeAuthoredSubfields` across every one of `MINED_FIELDS` at
 * once — the whole-`fieldsToApply` replacement for `report-finalize.cjs`'s
 * old per-field `withCap()` calls (one for `review`, one for `qa`, `code`
 * left on a bare mined-value assignment with no merge at all). `mined` is
 * the freshly-mined `{route, timing, review, qa, pipelines, code}` object;
 * `callerFields` is the caller's own (already schema-validated) `fields`
 * argument. A key with no entry in `AUTHORED_SUBFIELDS` (`route`/`timing`/
 * `pipelines`) passes the mined value through completely unchanged, exactly
 * as it always did.
 */
function applyAuthoredSubfields(mined, callerFields) {
  const out = {};
  for (const key of MINED_FIELDS) {
    out[key] = mergeAuthoredSubfields(key, mined[key], callerFields && callerFields[key]);
  }
  return out;
}

/**
 * #486 — every hand-written per-field shape check that used to live here
 * (route/timing/review/qa/pipelines/code, each with its own object-key
 * allowlist, non-negative-integer check, severity-bucket shape, ...) is GONE
 * outright, not narrowed: `validateMinedFieldsShape` below now validates
 * each present field generically, against that field's own sub-schema in the
 * shipped `BASE_SCHEMA` (`report-schema-store.cjs`), via
 * `schema-validate.cjs`'s own `validateValue` — the SAME dialect/engine that
 * validates a tool's own `inputSchema` arguments (#304) and, since this
 * Task, the assembled report document itself (`report-persist.cjs`'s
 * `persistReport`). There is exactly one description of route/timing/
 * review/qa/pipelines/code's shape left in this codebase: the schema file.
 * A hand-rolled mirror here could drift from it silently; a derived check
 * cannot, because there is nothing left to drift — it reads the same object
 * `report-persist.cjs` reads.
 */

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
 * the report data principles already say every mined field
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
 *
 * **#478 — THE `"none"` SENTINEL ITSELF IS WITHDRAWN, without discarding
 * the reasoning above.** The paragraphs above are kept, not deleted, because they
 * explain why `"none"` existed and were correct for their own moment — the
 * premise this whole decision rested on was "the ONLY way to produce a
 * finalized report with every mined field `null` was silence [...] the
 * only way left to reach that same all-`null` shape is the caller writing
 * the literal string `"none"`". Task #477 removed that premise entirely:
 * `report_finalize` now mines route/timing/review/qa/pipelines/code
 * UNCONDITIONALLY, from GitLab, on every call — there is no longer a code
 * path in which finalizing without computing these fields is even
 * possible, `fields` argument or not. A caller can therefore no longer
 * honestly assert "this Task has nothing to mine" at all: `timing` in
 * particular is minable from `resource_label_events`, which exist for
 * every Task, including a pure tracker chore that never grew a branch —
 * the exact case `"none"` used to name as its own motivating example.
 * `validateMinedFields` now refuses `"none"` outright, by name, alongside
 * an omitted or empty argument; `refuseFieldsRequired` below no longer
 * offers it as an escape.
 */
function refuseFieldsRequired() {
  return refuse(
    'mined-fields-required',
    'fields is required — pass the mined-field object (any subset of route/timing/review/qa/pipelines/code — ' +
      'report_finalize mines these itself, from GitLab, unconditionally; only the sub-fields ' +
      'AUTHORED_SUBFIELDS declares — review.cap/qa.cap/code.tests_added — are actually caller-supplied). ' +
      'An omitted fields argument used to be silently accepted and produced a report ' +
      'indistinguishable from a deliberate "nothing to mine" — it is refused outright now, ' +
      'never guessed at. The literal sentinel string "none" used to be the one honest way to declare a genuine ' +
      '"nothing to mine" Task — withdrawn once mining became unconditional: there is no longer a ' +
      'Task this argument can honestly declare has nothing to mine.',
    {},
  );
}

/**
 * The shared shape-check both `validateMinedFields` (report_finalize) and
 * `validateMinedFieldsCorrection` (report_correct_mined_fields) apply to an
 * ACTUAL fields object — never called with `undefined`, or (since Task
 * #478 withdrew it as a shape either caller ever passes through to here —
 * see `validateMinedFields`'s own header) the former `"none"` sentinel;
 * each caller below refuses those two cases itself before ever reaching
 * here. Refuses a non-object, an EMPTY object (deliberately — see the
 * decision record above: `{}` is exactly as silent as an omitted argument,
 * so it is refused the same way rather than accepted as a no-op), any key
 * outside `MINED_FIELDS` (a business rule about which top-level keys this
 * ARGUMENT accepts — `schema-validate.cjs`'s own header explains why that
 * stays this tool's own domain rule rather than a shape fact the generic
 * validator should own), then validates each present field's VALUE
 * GENERICALLY against that field's own sub-schema in `BASE_SCHEMA`
 * (`report-schema-store.cjs`) — see the decision-record comment just above
 * this function for why the per-field hand-written mirrors are gone.
 *
 * Refuses, never repairs: a wrong-shaped value is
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
      'fields is an empty object — that is exactly as silent as an omitted argument; name at least one ' +
        'real field. Only the sub-fields AUTHORED_SUBFIELDS declares (review.cap/qa.cap/code.tests_added) are ' +
        'actually honoured by report_finalize any more — every other value is validated then discarded, ' +
        'mining now runs unconditionally — but the argument itself still cannot be silently ' +
        'empty',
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
    const err = schemaValidateValue(fields[key], BASE_SCHEMA.properties[key], key, resolveRef);
    if (err) {
      return refuse('mined-field-type', `"${err.path}" ${err.message}`, { path: err.path });
    }
  }
  return ok('mined-fields', {});
}

/**
 * Validates `report_finalize`'s own `fields` argument as a WHOLE (#344:
 * `fields` is now REQUIRED — an omitted argument is refused, see
 * `refuseFieldsRequired` and the decision record above).
 *
 * THE `"none"` SENTINEL IS WITHDRAWN — Task #478. #344 introduced it as the one
 * honest way to say "this Task genuinely has nothing to mine", back when an
 * omitted/empty `fields` argument was the only other way `report_finalize`
 * could ever produce a report with every mined field left `null` — that
 * reasoning was correct for its own moment, and is kept here, not deleted,
 * because it explains why the sentinel existed at all. Task #477 then made
 * `report_finalize` mine route/timing/review/qa/pipelines/code itself,
 * UNCONDITIONALLY, on every call — there is no longer a code path in which
 * finalizing without computing these fields is even possible, so "nothing
 * to mine" stopped being a claim a caller could honestly make: `timing` in
 * particular is minable from `resource_label_events`, which exist for
 * every Task, including a pure tracker chore with no branch, no MR and no
 * dispatch. `"none"` is refused outright now, by name, alongside an omitted
 * or empty argument — any other value is validated by
 * `validateMinedFieldsShape`.
 */
function validateMinedFields(fields) {
  if (fields === undefined) return refuseFieldsRequired();
  if (fields === 'none') {
    return refuse(
      'mined-fields-none-removed',
      '"none" is no longer accepted — report_finalize mines route/timing/review/qa/pipelines/code ' +
        'unconditionally now, so "this Task has nothing to mine" is no longer a claim a caller is ' +
        'in a position to make (timing in particular is minable from resource_label_events, which exist for ' +
        'every Task). Pass the mined-field object instead — only the sub-fields AUTHORED_SUBFIELDS declares ' +
        '(review.cap/qa.cap/code.tests_added) are actually honoured; every other value is validated then ' +
        'discarded',
      { fields },
    );
  }
  return validateMinedFieldsShape(fields);
}

/**
 * Validates `report_correct_mined_fields`'s own `fields` argument (#344
 * scope item 2). Also required — a correction with nothing to correct is
 * refused, same as at finalize — but the `"none"` sentinel is NOT accepted
 * here either: even before Task #478 withdrew it from `report_finalize`
 * too, `"none"` only ever meant "nothing to mine" at close time, which was
 * never a meaningful thing to say when correcting an ALREADY-finalized
 * report. A correction call must name at least one field it is actually
 * correcting.
 */
function validateMinedFieldsCorrection(fields) {
  if (fields === undefined) return refuseFieldsRequired();
  if (fields === 'none') {
    return refuse(
      'mined-fields-invalid',
      '"none" is not accepted anywhere any more — report_finalize withdrew it too, and it was ' +
        'never meaningful here: a correction must name at least one mined field actually being corrected',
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
 * task branch's merged diff. Re-running that SAME computation a day,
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
/**
 * #528 — decision record for this function and for `CARRY_FORWARD_MERGE_KEYS`
 * below, and for why the carry-forward Task #525 landed used to live ONLY in
 * `tooling/remine-report-fields.cjs` (`preserveTestsAdded`, since removed).
 * #525 fixed the `code.tests_added` drop for ITS OWN caller alone, by
 * pre-merging the stored `tests_added` into a freshly mined `code` object
 * before ever handing it to `applyMinedFieldsCorrection`. A DIRECT
 * `report_correct_mined_fields` call — the ORDINARY way a role corrects a
 * mined field, batch script or not — still went straight into
 * `appendCorrectionEntry`'s whole-object `out[key] = changes[key]` replace
 * below and dropped a stored `tests_added` the identical way #525's own
 * first pass did (505 already-finalized reports, before that first pass
 * repaired them). Moving the carry-forward HERE, into the one place every
 * caller of `applyMinedFieldsCorrection` actually goes through, closes the
 * gap for good — the batch script that first carried the fix (removed by
 * Task #799) called this exact function too, never a second implementation
 * that could drift from this one.
 *
 * WRITTEN GENERALLY — by key-diff, never by hardcoding the name
 * `tests_added` — because `tests_added` merely happens to be the only key
 * exhibiting this gap TODAY (confirmed under #525 against the shipped
 * schema: `code` has exactly 7 properties, `additionalProperties: false`,
 * see `report-schema-store.cjs`'s `BASE_SCHEMA`); a field added to `code`
 * LATER must not silently reopen the identical drop this Task closes.
 * `mergePreservingOmittedKeys(oldValue, newValue)` carries forward any key
 * `oldValue` has that `newValue` omits (via `hasOwnProperty`, never a
 * `!= null`-style check — a meaningful stored `0` is preserved exactly as
 * faithfully as a `73`), for every key, not one name in particular.
 *
 * WHY THIS IS SAFE — the "honest opposite case" (a correction that
 * legitimately means "this key is now absent"). This function is applied to
 * `code` alone (`CARRY_FORWARD_MERGE_KEYS` below), never folded into this
 * loop for every `changes[]` key generically, because the answer differs by
 * field:
 *   - Every OTHER sub-field `code` itself carries already has an explicit,
 *     non-omitted way to say "no value", per the report data
 *     principles (restated at the top of this file): a mined count is
 *     written as `0`, never left out; `modules` clears to `[]`, never to an
 *     absent key; `loc_unmeasured_reason` clears to explicit `null`, which
 *     this schema names by type. Only `tests_added` — a DELIBERATELY
 *     AUTHORED fact, never mined (`report-mining.cjs`'s own `mineCode` never
 *     produces it at all) — has no such escape hatch, so for `code`
 *     specifically, "the incoming object omits this key" can only ever mean
 *     "not touched by this correction", never "clear it" — the honest
 *     opposite case cannot arise here, by construction of the schema.
 *   - `outcome` is the field where blindly generalizing this merge to every
 *     `changes[]` key would be ACTIVELY WRONG, which is exactly why the
 *     scope stays a named list rather than "every object-valued change":
 *     `outcome`'s own schema makes `absorbedBy` FORBIDDEN when `value` is
 *     `"no-change"` (`validateOutcome`'s own header) — a correction that
 *     flips `value` from `"absorbed"` to `"no-change"` legitimately omits
 *     `absorbedBy` on purpose, and carrying the old `absorbedBy` forward
 *     would silently reintroduce a now-forbidden key, corrupting the very
 *     correction the caller just asked for. This IS the honest-absence case
 *     the general rule above cannot arise for `code` — it very much can for
 *     `outcome`, so `outcome` is left on the plain whole-value replace.
 *   - `route`/`timing`/`review`/`qa`/`pipelines` are left on the plain
 *     whole-value replace too: each is always re-mined and supplied as one
 *     complete object by `report_finalize`'s own mining path
 *     (`report-mining.cjs`), never as a partial one this module is expected
 *     to fill in, so there is no known gap for them to close the way
 *     `code.tests_added` had one.
 */
function mergePreservingOmittedKeys(oldValue, newValue) {
  if (!oldValue || typeof oldValue !== 'object' || Array.isArray(oldValue)) return newValue;
  if (!newValue || typeof newValue !== 'object' || Array.isArray(newValue)) return newValue;
  const merged = Object.assign({}, newValue);
  for (const key of Object.keys(oldValue)) {
    if (!Object.prototype.hasOwnProperty.call(newValue, key)) {
      merged[key] = oldValue[key];
    }
  }
  return merged;
}

// The one top-level report key that currently needs
// `mergePreservingOmittedKeys` — see that function's own header for why this
// is deliberately a scoped, named list rather than every `changes[]` key.
const CARRY_FORWARD_MERGE_KEYS = ['code'];

function appendCorrectionEntry(report, changes, reason) {
  const changed = {};
  const out = Object.assign({}, report);
  for (const key of Object.keys(changes)) {
    const incoming = CARRY_FORWARD_MERGE_KEYS.includes(key) ? mergePreservingOmittedKeys(report[key], changes[key]) : changes[key];
    changed[key] = {
      from: Object.prototype.hasOwnProperty.call(report, key) ? report[key] : null,
      to: incoming,
    };
    out[key] = incoming;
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
 * #447.
 * `report_correct_mined_fields` deliberately never touches either field
 * (see that tool's own header) — this is a DISTINCT tool built for a
 * DIFFERENT reason than the mined-fields correction path above, not an
 * extension of it.
 *
 * The report data principles justify a mined field's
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
 * distinction the report data principles spend their
 * own text establishing — the tool's own name would become false the
 * moment it did. Keeping the two apart costs nothing beyond one more small
 * module: the append-only MECHANISM itself — the
 * `{at, reason, fields: {from, to}}` shape, `corrections[]` only ever
 * growing — is shared via `appendCorrectionEntry` above, never duplicated.
 *
 * `fields` here is validated by `validateAuthoredTextCorrection` — an
 * object naming at least one of `adoptionEntryText`/`followUpsText`/
 * `followUps`, each present value checked against ITS OWN shape (a
 * non-empty string for the first two — the identical requirement
 * `report_finalize` already applies at close time — an array of
 * `{iid, shape}` for `followUps`, via `validateFollowUpsValue`). There is no
 * `outcome`-shaped second argument here: `outcome` is a mined-adjacent
 * decision field (`validateOutcome`'s own header), not authored prose, and
 * stays exactly where it already lives, in `applyMinedFieldsCorrection`.
 *
 * `followUps` (agent-core Task #575) joins THIS tool rather than growing a
 * dedicated one of its own — a deliberate answer to that Task's own "same
 * correction tool or its own?" question. The AUTHORED/MINED split this
 * file's own header already draws is about WHO writes a field and WHY, not
 * about whether the value happens to be a string: `followUps` is exactly as
 * authored as `followUpsText` is (the Architect decides both, once, at close
 * time, from knowledge that exists afterwards) — it is that field's
 * structured sibling, answering WHICH tails exist where `followUpsText`
 * answers WHY. Splitting it into a third tool over a type difference alone
 * (array vs. string) would multiply tools for a distinction this
 * architecture does not otherwise care about; the per-field validator
 * dispatch below (`validateFollowUpsValue` for `followUps`,
 * `validateNonEmptyString` for its two string siblings) is the one place
 * that type difference is actually handled, and the append-only correction
 * MECHANISM (`appendCorrectionEntry`) stays shared unchanged.
 */
const FOLLOW_UP_SHAPES = ['task', 'issue'];

/**
 * `followUps` value validator (agent-core Task #575) — an array of
 * `{iid, shape}`, `shape` one of `FOLLOW_UP_SHAPES`. Shared by
 * `report-finalize.cjs` (a fresh write) and `validateAuthoredTextCorrection`
 * below (a post-finalize repair) so the shape is checked in exactly one
 * place either way. Refuses, never coerces — the same "reject a wrong shape
 * outright" discipline every other validator in this file already follows.
 */
function validateFollowUpsValue(value, label) {
  const fieldLabel = label || 'followUps';
  if (!Array.isArray(value)) {
    return refuse('authored-follow-ups-value', `${fieldLabel} must be an array of {iid, shape} objects — got ${JSON.stringify(value)}`, { value });
  }
  for (let i = 0; i < value.length; i += 1) {
    const entry = value[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return refuse('authored-follow-ups-entry', `${fieldLabel}[${i}] must be an object {iid, shape} — got ${JSON.stringify(entry)}`, { index: i, entry });
    }
    const unknown = Object.keys(entry).filter((k) => k !== 'iid' && k !== 'shape');
    if (unknown.length > 0) {
      return refuse(
        'authored-follow-ups-entry-unknown-key',
        `${fieldLabel}[${i}] carries unrecognized key(s) ${JSON.stringify(unknown)} — allowed: ["iid", "shape"]`,
        { index: i, unknown },
      );
    }
    if (!Number.isInteger(entry.iid) || entry.iid < 1) {
      return refuse('authored-follow-ups-entry-iid', `${fieldLabel}[${i}].iid must be a positive integer — got ${JSON.stringify(entry.iid)}`, {
        index: i,
        iid: entry.iid,
      });
    }
    if (!FOLLOW_UP_SHAPES.includes(entry.shape)) {
      return refuse(
        'authored-follow-ups-entry-shape',
        `${fieldLabel}[${i}].shape must be one of ${JSON.stringify(FOLLOW_UP_SHAPES)} — got ${JSON.stringify(entry.shape)}`,
        { index: i, shape: entry.shape },
      );
    }
  }
  return ok('authored-follow-ups-value', { value });
}
const AUTHORED_TEXT_FIELDS = ['adoptionEntryText', 'followUpsText', 'followUps'];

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
    // Task #575: `followUps` is the one field in this set whose shape is not
    // a non-empty string — dispatched to its own validator; its two string
    // siblings keep the original check unchanged.
    const r = key === 'followUps' ? validateFollowUpsValue(fields[key], key) : validateNonEmptyString('authored-text-value', fields[key], key);
    if (!r.ok) return r;
  }
  return ok('authored-text-fields', {});
}

function applyAuthoredTextCorrection(report, fields, reason) {
  return appendCorrectionEntry(report, fields, reason);
}

/**
 * `branch` argument/correction validator (agent-core Task #517), shared by
 * `report_open` (a fresh write) and `report_correct_branch` (a repair of an
 * already-stored value) — the two places this project ever writes `branch`.
 * Three defects on one path motivated this, all reproduced against this
 * project's own already-persisted reports (agent-core Tasks #515/#516):
 *
 *   1. `report_open` used to accept `branch` only as a non-empty string —
 *      there was no way to say a Task never grew one, even though the
 *      stored document schema has admitted `branch: null` since #490 (a
 *      decision-only Task, never dispatched to an execution role, has
 *      nothing to diff). `null` is now a first-class, explicitly ACCEPTED
 *      argument value here — not merely tolerated: it means exactly what
 *      the schema's own field description already says, "this Task never
 *      had one".
 *   2. The literal string `"null"` (or `"none"`) used to be accepted
 *      SILENTLY as if it were a real branch name — `report_open`'s sibling
 *      `issue` argument was already coerced to a real `null` by its own
 *      caller (the Architect resolves it before dispatch), but `branch`
 *      itself never was. A stray `"null"` then mines as a real (bogus) ref
 *      later, at `report_finalize` time, producing `code-diff-unreadable`
 *      (`tools/lib/report-mining.cjs`) — a confusing failure far from its
 *      actual cause. Refused HERE, loudly, by name, instead: an obviously
 *      bogus branch name (case/whitespace-insensitive `"null"`/`"none"`, or
 *      empty/all-whitespace) is never silently stored as if it were real.
 *   3. Before this Task, nothing could ever repair a `branch` already
 *      wrongly stored this way: `report_correct_mined_fields` reaches only
 *      route/timing/review/qa/pipelines/code, `report_correct_authored_text`
 *      only adoptionEntryText/followUpsText, and `report_open` itself
 *      refuses outright once a report note already exists (finalized) or
 *      simply persists the SAME already-open draft's `branch` again (an
 *      open draft — #513's own reuse path — refreshes `branch` to whatever
 *      the CALLER passes, but a caller that does not yet know the stored
 *      value is wrong has nothing to pass that fixes it). `report_correct_
 *      branch` (this module's own new correction tool) is the repair path;
 *      it shares this exact validator so a "corrected" value can never
 *      itself land back in one of the same three bogus shapes.
 *
 * Returns `{ok:true, value}` (the ORIGINAL string, untouched — trimmed only
 * for the emptiness/bogus-name comparison, never for storage, the same
 * discipline the pre-existing non-empty-string check already used) or a
 * `{ok:false, rule, reason}` refusal naming exactly what was wrong.
 */
const BOGUS_BRANCH_NAMES = ['null', 'none'];

function validateBranchArgument(branch) {
  if (branch === null) {
    return ok('branch-argument', { value: null });
  }
  if (typeof branch !== 'string') {
    return refuse('branch-invalid-type', `branch must be a string or null, got ${JSON.stringify(branch)}`, { branch });
  }
  const trimmed = branch.trim();
  if (trimmed === '') {
    return refuse('branch-empty', 'branch is required and must be a non-empty string, or explicit null when this Task never had one', {
      branch,
    });
  }
  if (BOGUS_BRANCH_NAMES.includes(trimmed.toLowerCase())) {
    return refuse(
      'branch-bogus',
      `branch is the literal string ${JSON.stringify(branch)} — that reads as a placeholder for "no branch", not a ` +
        `real branch name; pass explicit null instead of a string spelling of ${JSON.stringify(BOGUS_BRANCH_NAMES)}`,
      { branch },
    );
  }
  return ok('branch-argument', { value: branch });
}

/**
 * `report_correct_branch`'s own repair path (agent-core Task #517) — see
 * `validateBranchArgument`'s own header for the full decision record.
 * Shares `appendCorrectionEntry` with every other correction tool in this
 * family: the superseded `branch` value is retained in `corrections[]`,
 * never dropped.
 *
 * `remined` (Task #517 rework r1, a Reviewer-found Critical) is the SECOND
 * half of this fix, without which correcting `branch` alone could produce a
 * SELF-CONTRADICTORY finalized report: `pipelines`/`code` are a MEASUREMENT
 * taken against whatever `branch` held at `report_finalize` time (a real
 * diff, or the genuine zero a null branch mines — `tools/lib/
 * report-mining.cjs`), so silently changing `branch` afterward without
 * touching those two fields leaves a report claiming a diff against a
 * branch that no longer matches it — a null branch carrying a non-zero
 * diff, or the reverse, a real branch still carrying the zero its OLD null
 * branch produced. Nothing else in this codebase could ever catch this:
 * `persistReport` validates document SHAPE only, and
 * `validateFinalizedCompleteness` (the one cross-field check that exists)
 * has no rule tying `branch` to `code`/`pipelines` — both would happily
 * persist the contradiction.
 *
 * THE INVARIANT THIS ENFORCES: a report's `branch` and its mined `code`/
 * `pipelines` must always describe the SAME thing. On a DRAFT report this
 * is trivially true by construction — `code`/`pipelines` have not been
 * mined yet (still `null`, `report_open`'s own initial shape), so there is
 * no contradiction a branch correction could ever create; `remined` is
 * correctly omitted for that case (see `report-correct-branch.cjs`'s own
 * handler — this is the same "no contradiction possible" reasoning that
 * already justified letting this tool touch a draft report at all). On an
 * ALREADY-FINALIZED report, `code`/`pipelines` already hold a real
 * measurement against the OLD branch value, so the correction MUST replace
 * them with a fresh measurement against the NEW one, in the SAME atomic
 * write — never leave the old measurement standing next to a new `branch`.
 *
 * RE-MINE, NEVER REFUSE, ON A FINALIZED REPORT — the same "automatic,
 * never merely blocking" choice `report_finalize`'s own open-dispatch-
 * window sweep (#352) and this project's every other "wedge vs. repair"
 * decision already make. Refusing a branch correction outright on a
 * finalized report would recreate the EXACT wedge this whole Task exists to
 * remove: the concrete #515/#516 case is a report that finalized (or tried
 * to) with a WRONG branch already baked in — refusing to touch `code`/
 * `pipelines` there would leave the correction only half done, silently
 * reintroducing the contradiction this paragraph exists to prevent, one
 * field later. `code`/`pipelines` ARE recomputable — the identical
 * reasoning `report_correct_mined_fields` already rests on (a mined value
 * is a COMPUTATION over already-immutable tracker history, re-runnable to
 * the same answer at any later time, never an eyewitness fact like
 * `dispatches[]`'s `started`/`ended`) — so re-mining them here is not a
 * second guess, it is re-applying the SAME deterministic mining procedure
 * `report_finalize` already used, against the corrected branch instead of
 * the wrong one.
 *
 * `remined` is `{pipelines, code}` (both keys), computed by
 * `report-correct-branch.cjs`'s own handler via the SAME
 * `mineReportFields` orchestrator `report_finalize` calls — never a second
 * mining implementation — or `undefined`/omitted for a still-draft report,
 * where no re-mine is needed or attempted. When present, BOTH `pipelines`
 * and `code` are folded into the SAME `corrections[]` entry as `branch`
 * itself — one atomic record naming what happened to all three fields
 * together, never two separate entries that could disagree about which
 * `branch` a given `code`/`pipelines` pair was measured against.
 */
function applyBranchCorrection(report, branch, reason, remined) {
  const changes = { branch };
  if (remined) {
    changes.pipelines = remined.pipelines;
    changes.code = remined.code;
  }
  return appendCorrectionEntry(report, changes, reason);
}

// `hint` (optional, Task #702): what the caller should write — appended to the refusal so a missing answer
// says what to put there instead of only that it is missing.
function validateNonEmptyString(rule, value, label, hint) {
  if (typeof value !== 'string' || value.trim() === '') {
    return refuse(rule, `${label} is required and must be a non-empty string — an omitted answer reads as "not checked", never as "none"${hint ? ` — ${hint}` : ''}`, {
      value,
    });
  }
  return ok(rule, { value });
}

/**
 * Renders the short human-readable summary table
 * for skimming — mining reads the JSON fence alone, never this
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
  '**Note:** this report was migrated from the earlier prose format, but its adoption-entry/follow-ups ' +
  'answers could not be safely recovered — the note carried literally one of the two paragraph markers, ' +
  'never both, a shape a genuine report_finalize call can never produce. Recorded explicitly as ' +
  '`legacyAnswersUnrecoverable: true` in the JSON fence below, never left silently indistinguishable from ' +
  '"no answer was ever recorded".';

// Task #604 — a fixed, server-written paragraph restating what this Task's
// own GitLab time-tracking figures actually measure, written where a
// TRACKER reader meets the number (this comment), never only where a
// reader of this module's own source would. Rendered automatically by
// renderReportComment below, once the report is finalized and it actually
// carries a dispatch window to explain — never something a caller has to
// remember to ask for. Carries no tracker-specific fact of its own (no
// project name, no internal issue number): this string ships verbatim to
// every consumer of this file, the same portability bar every other
// user-facing string in this module already meets.
const TIME_SPENT_NOTE =
  "**Time spent:** this Task's own GitLab time-tracking figures (`timeSpent`, and any `add_spent_time` " +
  'entries attached to it) measure WALL CLOCK per dispatch window — its own `started` to the moment of its ' +
  'handoff (or, for one named exception, the moment the Task was closed) — including any time it spent ' +
  "queued or parked, never only the time actually spent working. See this project's own time-tracking " +
  'documentation for the full definition and any recorded exceptions.';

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
 *
 * `TIME_SPENT_NOTE` (Task #604) renders automatically once `report.draft`
 * is `false` AND the report actually carries at least one `dispatches[]`
 * entry — a pure tracker chore with an empty `dispatches[]` has no time
 * figure to explain. Unlike the two answer paragraphs above, this one is
 * never a caller-supplied value at all: it is a FIXED string, so every
 * finalized report on this project restates the same definition, whether
 * or not the closing caller remembered to say anything about it.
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
  if (report.draft === false && Array.isArray(report.dispatches) && report.dispatches.length > 0) {
    parts.push(TIME_SPENT_NOTE);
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
 * capability a consumer ever had or needs (see `legacyAnswersUnrecoverable`).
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

// DERIVED from the shipped schema file (#486), never a second hand-written
// mirror of it — see BASE_SCHEMA.properties.outcome. The two closed values
// `outcome.value` may ever carry are #347's own "a Task can ship a decision
// instead of a diff" (the concrete case: #339, a disproved hypothesis,
// code.commits: 0, branch deleted, MR never merged).
const OUTCOME_SCHEMA = BASE_SCHEMA.properties.outcome;
const DISPATCHES_UNAVAILABLE_SCHEMA = BASE_SCHEMA.properties.dispatchesUnavailable;
const OUTCOME_VALUES = OUTCOME_SCHEMA.properties.value.enum;
const OUTCOME_KEYS = Object.keys(OUTCOME_SCHEMA.properties);

/**
 * Validates `report_finalize`'s own `outcome` argument (#347). `outcome`
 * itself is optional — `null`/`undefined` both mean "no outcome to record",
 * the ordinary case (`code.commits` above 0, the normal shipped-a-diff
 * path) — and pass unconditionally, `codeCommits` unchecked. When an actual
 * value is supplied, its SHAPE (object, only `value`/`absorbedBy` keys,
 * `value` one of `OUTCOME_VALUES`, `absorbedBy` a positive integer when
 * present) is validated GENERICALLY against `OUTCOME_SCHEMA` (#486) — never
 * a second hand-written mirror of it. TWO business rules the schema dialect
 * genuinely cannot express (no conditional-required keyword, no cross-field
 * arithmetic) stay hand-coded on top:
 *   - `absorbedBy` is required exactly when `value` is "absorbed" (and
 *     forbidden — not merely optional — when `value` is "no-change", so a
 *     stray iid can never sit unexplained on a no-diff-but-not-absorbed
 *     record) — its own TYPE, once present, is already schema-checked above;
 *   - it is refused outright unless `codeCommits` (the code.commits value
 *     THIS SAME report_finalize call is about to persist — never a stale
 *     figure from an earlier call, since a report is only ever finalized
 *     once) is exactly `0` — "populated only when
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
  const shapeErr = schemaValidateValue(outcome, OUTCOME_SCHEMA, 'outcome', resolveRef);
  if (shapeErr) {
    return refuse('outcome-type', `"${shapeErr.path}" ${shapeErr.message}`, { outcome });
  }
  if (outcome.value === 'absorbed') {
    if (outcome.absorbedBy === undefined) {
      return refuse(
        'outcome-absorbed-by',
        'outcome.absorbedBy is required when outcome.value is "absorbed" — the schema dialect has no conditional-required keyword',
        {},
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
      `outcome may only be recorded when this call's code.commits is 0 (a decision recorded with ` +
        `no shipped diff) — this call's code.commits is ${JSON.stringify(codeCommits)}`,
      { codeCommits },
    );
  }
  return ok('outcome-type', {});
}

/**
 * Validates `dispatchesUnavailable` (Task #544 rework r1) — the retroactive
 * repair marker for an already-finalized report whose `dispatches[]` is
 * empty despite real evidence a dispatch once happened (a shipped diff, a
 * self-documented "opened at close" note, ...), and whose own local record
 * of that dispatch has since been confirmed unattributable by any means
 * this project's tooling can join. Modeled directly on `validateOutcome`
 * just above: shape-checked against the schema's own sub-object, then a
 * precondition the schema dialect cannot express is hand-checked here.
 * `dispatches` is the CALL's own already-known array — never re-read from
 * the object being validated — mirroring `validateOutcome`'s own
 * `codeCommits` parameter shape.
 *
 * TWO hand-checks, neither expressible in the JSON Schema dialect:
 *   1. `dispatches` must be EMPTY. This field asserts something about the
 *      ABSENCE of dispatches[] entries; a report that already carries real
 *      entries has nothing for it to explain, and setting it there would
 *      let a stale marker silently outlive the exact restoration that
 *      makes it wrong (`tooling/restore-missing-dispatches.cjs`'s own
 *      "restore" mode always targets a report this same precondition
 *      would otherwise let `--mark-unavailable` clobber).
 *   2. `reason` must be one of `token-split-reason.cjs`'s own closed set —
 *      re-checked here via `isKnownTokenSplitUnmeasurableReason` even
 *      though the JSON Schema's own `enum` already constrains it, so this
 *      hand-coded gate never merely trusts the JSON literal to have stayed
 *      in sync with the source module.
 */
function validateDispatchesUnavailable(dispatchesUnavailable, dispatches) {
  if (dispatchesUnavailable === null || dispatchesUnavailable === undefined) {
    return ok('dispatches-unavailable-type', {});
  }
  const shapeErr = schemaValidateValue(dispatchesUnavailable, DISPATCHES_UNAVAILABLE_SCHEMA, 'dispatchesUnavailable', resolveRef);
  if (shapeErr) {
    return refuse('dispatches-unavailable-type', `"${shapeErr.path}" ${shapeErr.message}`, { dispatchesUnavailable });
  }
  if (!isKnownTokenSplitUnmeasurableReason(dispatchesUnavailable.reason)) {
    return refuse(
      'dispatches-unavailable-unknown-reason',
      `dispatchesUnavailable.reason "${dispatchesUnavailable.reason}" is not one of tools/lib/token-split-reason.cjs's ` +
        'own closed set — never a free-text excuse',
      { reason: dispatchesUnavailable.reason },
    );
  }
  const list = Array.isArray(dispatches) ? dispatches : [];
  if (list.length !== 0) {
    return refuse(
      'dispatches-unavailable-requires-empty-dispatches',
      `dispatchesUnavailable may only be recorded when "dispatches" is empty — this report carries ${list.length} ` +
        'entr' + (list.length === 1 ? 'y' : 'ies') + ', which has nothing for this field to explain',
      { dispatchCount: list.length },
    );
  }
  return ok('dispatches-unavailable-type', {});
}

/**
 * The completeness rules a FINALIZED report must satisfy that the shipped
 * JSON Schema genuinely CANNOT express (agent-core Task #486, "Completeness
 * at close — user decision, 2026-09-04", item 4 of the pinned design
 * decisions) — every one of them a CROSS-FIELD or dynamic-role rule, not a
 * shape fact any keyword in `schema-validate.cjs`'s dialect (no
 * "if"/"then"/"else", no "dependentRequired") can state. Called by
 * `item-close.cjs`'s own Task-arm gate — see `report-persist.cjs`'s own
 * header for why this is a CLOSE-time check, not a write-time one, for the
 * last three rules below.
 *
 *   - EVERY ONE of `ASSERTABLE_FIELDS` (route/timing/pipelines/code — every
 *     field genuinely minable from data every Task has) must never be
 *     `null` on a finalized report — checked HERE independently of
 *     `report_finalize`'s own `validateAssertableFieldsPresent` (same rule,
 *     same field list, deliberately re-run at a SECOND point) precisely so
 *     `report_correct_mined_fields` cannot silently reopen this gap for one
 *     of these four fields after finalize: that tool's own
 *     `validateMinedFieldsCorrection` has no completeness check of its own,
 *     and closing a Task is the one place every write path funnels through
 *     eventually. Unlike the three rules below, this one is intentionally
 *     enforced at BOTH `report_finalize` time AND here — nothing about
 *     correcting one of these four fields back to `null` is ever
 *     legitimate, so there is no "interim, not yet complete" state for it to
 *     protect the way the outcome-correction workflow needs for `mr` below.
 *   - `review`/`qa` may be `null` ONLY when `dispatches[]` carries no
 *     non-`autoClosed` entry for that role — the server verifies this
 *     itself, mechanically, by reading the SAME `dispatches[]` array the
 *     report already carries, rather than trusting a caller's claim that a
 *     role was never actually dispatched.
 *   - `mr` may be `null` ONLY when `outcome` is present — a report with no
 *     merge request either shipped no diff and RECORDS why (`outcome`,
 *     #347's "a Task can ship a decision instead of a diff"), or it is
 *     simply missing data nobody supplied yet.
 *   - the token-split presence rule (`validateTokenSplitPresence` above,
 *     narrowed from per-report to per-entry by Task #541) is checked HERE,
 *     at close time — this is the only place it actually runs (see that
 *     function's own header) — so ANY already-finalized report reaching
 *     `item_close` (a report `report_finalize` itself produced, or one
 *     reshaped afterward by a correction tool) is held to the identical
 *     bar, never assumed clean just because it once passed shape validation.
 *
 * DELIBERATELY NOT EXTENDED to `branch`/`adoptionEntryText`/`followUpsText`
 * (agent-core Task #490, which widened `branch`/`adoptionEntryText` to admit
 * `null` in the base document schema; agent-core Task #496, which did the
 * identical widening for `followUpsText` — `adoptionEntryText`'s twin,
 * introduced by the same #350 change): none of the three needs a hand-coded
 * completeness rule here, because — unlike `mr`/`review`/`qa` above — no
 * currently-shipped write path can ever persist a NEW `null` for any of them
 * in the first place, so there is no "shape-valid but incomplete" state for
 * this close-time gate to catch. `report_open`'s own required non-empty-string
 * `branch` argument, and `report_finalize`'s/`report_correct_authored_text`'s
 * own required non-empty-string `adoptionEntryText`/`followUpsText` checks,
 * already refuse one outright, independently of what the schema permits
 * structurally — see the schema files' own comments on these three fields
 * for the full reasoning.
 */
function validateFinalizedCompleteness(report) {
  for (const key of ASSERTABLE_FIELDS) {
    if (report[key] === null || report[key] === undefined) {
      return refuse(
        'finalized-field-missing',
        `"${key}" is null on a finalized report, and no assertedFields.${key} was ever supplied to fill it — ` +
          'a finalized report must never carry a silent null for a field every Task can genuinely mine ' +
          '(route/timing/pipelines/code). Re-run report_finalize with an "assertedFields" entry for this field, ' +
          'or report_correct_mined_fields with a real value, before this Task can close',
        { key },
      );
    }
  }

  const dispatches = Array.isArray(report.dispatches) ? report.dispatches : [];
  // agent-core Task #558 rework r1 (Reviewer-caught): keyed off the ONE
  // shared `isGuessedBoundEntry` predicate, never a bare `finalizeUpperBound`
  // check re-derived here — that re-derivation is exactly what silently
  // dropped the LEGACY zero-length `autoClosed` shape the first time this
  // exclusion was written, reinterpreting an already-finalized report's
  // stored history. A round auto-closed because the NEXT round opened
  // (`autoCloseOpenWindowsForNewRound`) is a REAL dispatch that genuinely
  // ran and must still count as "live" here; only a genuinely GUESSED
  // window (current `finalizeUpperBound: true` shape, or the legacy
  // `autoClosed: true` + `ended === started` shape) is excluded — see
  // `isGuessedBoundEntry`'s own header for the full account, and
  // `report-mining.cjs`'s `mineReviewQaRounds` for the identical exclusion
  // drawn the same way.
  const hasLiveDispatchFor = (role) => dispatches.some((d) => d.role === role && !isGuessedBoundEntry(d));

  if (report.review === null && hasLiveDispatchFor('reviewer')) {
    return refuse(
      'finalized-review-null',
      '"review" is null but dispatches[] carries a live "reviewer" entry — a Task that was actually reviewed ' +
        'must carry review data, never null',
      {},
    );
  }
  if (report.qa === null && hasLiveDispatchFor('qa')) {
    return refuse(
      'finalized-qa-null',
      '"qa" is null but dispatches[] carries a live "qa" entry — a Task that actually went through QA must ' +
        'carry qa data, never null',
      {},
    );
  }
  const hasOutcome = report.outcome !== null && report.outcome !== undefined;
  if (report.mr === null && !hasOutcome) {
    return refuse(
      'finalized-mr-null',
      '"mr" is null but "outcome" is absent — a finalized report with no merge request must record why via ' +
        '"outcome" (a decision recorded with no shipped diff), never leave "mr" null with no explanation',
      {},
    );
  }
  const tokenPresenceCheck = validateTokenSplitPresence(report.dispatches, report.tokensUnavailable);
  if (!tokenPresenceCheck.ok) return tokenPresenceCheck;

  return ok('finalized-completeness', {});
}

/**
 * The fields `report_finalize`'s own `assertedFields` escalation argument
 * may ever name — exactly the four MINED fields genuinely minable from data
 * every Task has (agent-core Task #486, "Completeness at close" pinned
 * decision 5). `review`/`qa`/`mr` each already have their own dedicated
 * null-is-legitimate rule (`validateFinalizedCompleteness` above) — they are
 * never escalated through this path, since a `null` there is either
 * genuinely correct (no dispatch, no MR) or its own business-rule refusal,
 * never a case of mining "producing nothing" the way route/timing/pipelines/
 * code rarely can.
 */
const ASSERTABLE_FIELDS = ['route', 'timing', 'pipelines', 'code'];

/**
 * Validates `report_finalize`'s own `assertedFields` argument (#486, pinned
 * decision 5: "when mining genuinely produces nothing for a field the
 * finalized profile requires, report_finalize REFUSES, naming the field
 * path ... The one way past that refusal is an explicit caller-supplied
 * value for exactly that field"). `minedFields` is THIS SAME call's own
 * already-mined `{route, timing, review, qa, pipelines, code}` object,
 * computed by `report-mining.cjs` BEFORE this argument is ever consulted —
 * an assertion is refused outright for any field mining already produced a
 * real value for: this escape exists for the rare case mining genuinely
 * could not compute a value, never as a way to override one it did.
 */
function validateAssertedFields(assertedFields, minedFields) {
  if (assertedFields === undefined || assertedFields === null) {
    return ok('asserted-fields', {});
  }
  if (typeof assertedFields !== 'object' || Array.isArray(assertedFields)) {
    return refuse('asserted-fields-type', `assertedFields must be an object or null, got ${JSON.stringify(assertedFields)}`, { assertedFields });
  }
  const keys = Object.keys(assertedFields);
  const unknown = keys.filter((k) => !ASSERTABLE_FIELDS.includes(k));
  if (unknown.length > 0) {
    return refuse(
      'asserted-fields-unknown-key',
      `assertedFields carries unrecognized key(s) ${JSON.stringify(unknown)} — allowed: ${JSON.stringify(ASSERTABLE_FIELDS)} ` +
        '(review/qa/mr each have their own null-is-legitimate rule already and are never asserted through this path)',
      { unknown, allowed: ASSERTABLE_FIELDS },
    );
  }
  for (const key of keys) {
    const entry = assertedFields[key];
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      return refuse('asserted-fields-entry-type', `assertedFields.${key} must be an object, got ${JSON.stringify(entry)}`, { key, entry });
    }
    if (!Object.prototype.hasOwnProperty.call(entry, 'value')) {
      return refuse('asserted-fields-entry-missing-value', `assertedFields.${key}.value is required — the asserted value itself`, { key });
    }
    const reasonCheck = validateNonEmptyString('asserted-fields-entry-reason', entry.reason, `assertedFields.${key}.reason`);
    if (!reasonCheck.ok) return reasonCheck;

    if (minedFields[key] !== null && minedFields[key] !== undefined) {
      return refuse(
        'asserted-fields-not-needed',
        `assertedFields.${key} was supplied but mining already produced a value for "${key}" — this escape exists only ` +
          'for a field mining genuinely could not compute, never to override a real one',
        { key },
      );
    }

    // The asserted VALUE is shape-checked against the SAME sub-schema
    // mining's own output is checked against (#486) — never a second,
    // looser mirror of route/timing/pipelines/code's own shape.
    const shapeErr = schemaValidateValue(entry.value, BASE_SCHEMA.properties[key], key, resolveRef);
    if (shapeErr) {
      return refuse('asserted-fields-entry-value-type', `"${shapeErr.path}" ${shapeErr.message}`, { path: shapeErr.path });
    }
  }
  return ok('asserted-fields', {});
}

/**
 * Applies an ALREADY-VALIDATED `assertedFields` argument onto the mined
 * `fieldsToApply` object, returning a NEW object (never mutates its input)
 * plus the additive `assertedFieldsRecord` to persist on the report itself
 * (`{field: {reason}}` — never the value, which already lives in that
 * field's own top-level slot exactly like a mined one). `null`/`undefined`
 * is a no-op, returning `fieldsToApply` untouched and `null` for the
 * record — the ordinary case, `report.assertedFields` staying
 * absent-as-null exactly like every other additive field before its first
 * real use.
 */
function applyAssertedFields(fieldsToApply, assertedFields) {
  if (assertedFields === undefined || assertedFields === null) {
    return { fieldsToApply, assertedFieldsRecord: null };
  }
  const out = Object.assign({}, fieldsToApply);
  const record = {};
  for (const key of Object.keys(assertedFields)) {
    out[key] = assertedFields[key].value;
    record[key] = { reason: assertedFields[key].reason };
  }
  return { fieldsToApply: out, assertedFieldsRecord: record };
}

/**
 * The `report_finalize`-own half of pinned decision 5 — DELIBERATELY NOT
 * folded into `validateFinalizedCompleteness` (which is a CLOSE-time gate,
 * `report-persist.cjs`'s own header explains why): "report_finalize
 * REFUSES, naming the field path" is this Task's own words for exactly this
 * check, scoped to THIS tool's own mining/escalation flow, checked AFTER
 * `applyAssertedFields` has already had its chance to fill a genuine gap —
 * never a generic persist-time rule every other report write path would
 * also have to satisfy. Called with the ALREADY-MERGED `fieldsToApply` (post
 * mining, post assertedFields) — a field still `null` here means BOTH
 * mining and the caller's own escalation argument came up empty for it.
 */
// Covers the FULL `ASSERTABLE_FIELDS` set — route/timing/pipelines/code,
// every one of the finalized profile's own mined fields — never narrowed to
// one of the four. An earlier version of this function scoped the refusal
// to "code" alone, reasoning that `mineRoute`/`mineTiming` return `null`
// whenever `resource_label_events` is empty (a condition common in this
// repository's own SYNTHETIC test fixtures, rare for a real Task) and that
// guarding the other three would mean rewriting the fixtures that rely on
// it. An Architect-and-user audit overturned that narrowing: pinned
// decision 5's own wording is unconditional over every field the finalized
// profile requires, "a test fixture would need updating" is a cost to pay,
// never a reason to narrow a product rule, and this repository's own
// `tests/mcp-gitlab-report.test.sh` already had a "valid finalize succeeds"
// case asserting `route`/`timing` stayed `null` after a real finalize call
// — proof the gap was not merely theoretical. The fixtures were updated
// (a minimal `resource_label_events` fixture per fake server) instead.
function validateAssertableFieldsPresent(fieldsToApply) {
  for (const key of ASSERTABLE_FIELDS) {
    if (fieldsToApply[key] === null || fieldsToApply[key] === undefined) {
      return refuse(
        'finalized-field-missing',
        `"${key}" is null after mining, and no assertedFields.${key} was supplied to fill it — a finalized report ` +
          `must never carry a silent null for a field every Task can genuinely mine; pass "assertedFields": ` +
          `{"${key}": {"value": ..., "reason": "..."}} with the user's own explicit value if mining genuinely ` +
          'could not compute it',
        { key },
      );
    }
  }
  return ok('finalized-fields-present', {});
}

/**
 * agent-core Issue #606 / Task #607 — `code.tests_added` is REQUIRED at
 * `report_finalize` once `code` itself is known to be a real object.
 * Mining never produces this sub-field at all (`report-mining.cjs`'s own
 * `mineCode` header) — it is the ONE sub-field of `code` whose only source
 * is ever the caller, so "the caller genuinely never supplied a number" is
 * now a NAMED refusal, never a silently missing key (the #606 intake
 * decision, taken with the user: "nobody counted" stops being a
 * representable state, so the absent-vs-0 question the consumer's own
 * filing raised never needs answering — a project with no discrete test
 * methods passes 0, a project that has them counts them). Called with the
 * ALREADY-MERGED `fieldsToApply` (post `applyAuthoredSubfields`, post
 * `applyAssertedFields`), AFTER `validateAssertableFieldsPresent` has
 * already had its chance to refuse a still-null `code` outright — through
 * `report_finalize`'s own actual call order, `code` is therefore always a
 * real object by the time this function runs (that earlier check already
 * refused the call otherwise). The `code === null || undefined` branch below
 * is DEFENSIVE, not a documented path this call order can reach: it exists
 * so this function stays correct if it is ever called directly, or from a
 * different order, without a `code`-presence check already having run —
 * never a caller-facing behaviour report_finalize itself relies on. Kept
 * anyway, and exercised directly (never only through report_finalize) by
 * this file's own test coverage, so the defensive branch does not silently
 * rot into dead, unverified code.
 */
function validateTestsAddedRequired(fieldsToApply) {
  const code = fieldsToApply.code;
  if (code === null || code === undefined) return ok('code-tests-added-required', {});
  if (typeof code.tests_added !== 'number') {
    return refuse(
      'code-tests-added-required',
      'fields.code.tests_added is required at report_finalize — count the ' +
        "test methods this Task's own diff adds and pass that number; pass 0 when the project has no discrete " +
        'test methods to count. To stop passing it by hand, declare the project\'s rule once in its config file ' +
        '(.claude/mcp-gitlab-config.json): "testsAdded": {"fixed": 0} for a project with no discrete test methods, ' +
        'or {"pattern": "<regex>", "paths": "<regex>"} to count matching added diff lines. "Nobody counted" is no ' +
        'longer a representable state.',
      { path: 'code.tests_added' },
    );
  }
  return ok('code-tests-added-required', {});
}

module.exports = {
  REPORT_SCHEMA,
  DISPATCH_KINDS,
  TOKEN_FIELDS,
  MINED_FIELDS,
  AUTHORED_SUBFIELDS,
  mergeAuthoredSubfields,
  applyAuthoredSubfields,
  extractReport,
  findReportNote,
  validateTokenSplit,
  nowIso,
  stampEnded,
  validateEndedNotBeforeStarted,
  validateDispatchEntry,
  CLOSE_DELAYED_CAUSES,
  validateDispatchPatch,
  applyDispatchPatch,
  isDispatchEntryTimeLogged,
  isDispatchEntryTimeLogPending,
  lockDispatchEntryTimeLogPending,
  clearDispatchEntryTimeLogPending,
  markDispatchEntryTimeLogged,
  isDispatchEntryTimeLogAttemptFailed,
  markDispatchEntryTimeLogAttemptFailed,
  DISPATCH_ENTRY_CORRECTION_FIELDS,
  validateDispatchEntryCorrectionFields,
  dispatchEntryCorrectionIsNoop,
  applyDispatchEntryCorrection,
  sweepOpenDispatchWindows,
  autoCloseOpenWindowsForNewRound,
  isGuessedBoundEntry,
  validateTokenSplitPresence,
  buildDispatchEntry,
  validateMinedFields,
  validateMinedFieldsCorrection,
  applyMinedFieldsCorrection,
  appendCorrectionEntry,
  mergePreservingOmittedKeys,
  CARRY_FORWARD_MERGE_KEYS,
  AUTHORED_TEXT_FIELDS,
  validateAuthoredTextCorrection,
  applyAuthoredTextCorrection,
  FOLLOW_UP_SHAPES,
  validateFollowUpsValue,
  validateBranchArgument,
  applyBranchCorrection,
  validateOutcome,
  validateDispatchesUnavailable,
  validateNonEmptyString,
  validateFinalizedCompleteness,
  ASSERTABLE_FIELDS,
  validateAssertedFields,
  applyAssertedFields,
  validateAssertableFieldsPresent,
  validateTestsAddedRequired,
  renderSummaryTable,
  renderReportComment,
};
