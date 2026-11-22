#!/usr/bin/env node
// VENDORED from agent-core@v2.37.0 — do not edit here; open a task in agent-core
/*
 * subagentStatusLine renderer (Claude Code >= 2.1.205) — a per-task command
 * that overrides the default subagent panel row with the task label, the
 * resolved model, elapsed time, token count, effort and a colored
 * context-window fill bar.
 *
 * Row shape (Task #83, amended 2026-08-08): six segments, in this fixed
 * order —
 *   1. task label   — the dispatch's own label, see `resolveTaskLabel` below;
 *   2. model         — `task.model`, as resolved by Claude Core;
 *   3. elapsed time  — derived defensively from `task.startTime`, see
 *                       `computeElapsedMs`; omitted only when the value
 *                       can't be interpreted into a sane duration (i.e. it
 *                       parses to a negative one) — NOT when a correctly
 *                       parsed duration is merely large. A long-running or
 *                       stuck dispatch is exactly the anomaly this segment
 *                       exists to surface; nulling it out past some
 *                       duration threshold would hide precisely that;
 *   4. token count   — `task.tokenCount`, human-readable (e.g. "88k");
 *   5. effort        — `task.effort` (v2.1.214+), rendered verbatim when
 *                       present; omitted entirely (never a placeholder) when
 *                       absent, per the same "omit rather than mislead"
 *                       discipline as elapsed. Ranked LAST among the
 *                       degradable segments: it is the FIRST one dropped
 *                       when `columns` runs short, because no agent-def in
 *                       this repository currently pins it, so it renders
 *                       here only when a consumer's own agent-defs do;
 *   6. context fill  — the colored bar plus percentage, as before.
 * There is deliberately no separate "agent name" segment (user decision,
 * 2026-08-08): the payload carries no field identifying the subagent's role
 * — `task.type` is a *task* type constant, and `task.name` is populated only
 * when the dispatching call passes an explicit `name`, which this
 * ecosystem's dispatches never do. Making that segment real would mean
 * changing the vendored dispatch contract itself for a panel cosmetic.
 *
 * Task label source: the payload carries NO subagent_type field either.
 * Resolution order is `name` when present; else `description` (dispatch
 * descriptions in this ecosystem name the role, e.g. "Coder: Task #78
 * impl"); else the always-present `type` as the last resort — see
 * `resolveTaskLabel`. The resolved label is truncated uniformly to the
 * width-derived budget computed in `renderTask`, regardless of which of the
 * three sources produced it.
 *
 * `startTime`'s format is undocumented (v2.1.205+ only documents the field's
 * existence): epoch milliseconds, epoch seconds and an ISO 8601 string are
 * all plausible. `computeElapsedMs` detects the encoding defensively by
 * magnitude/parseability and never invents a state file to time dispatches
 * itself — when the value can't be interpreted at all (unparseable, or a
 * magnitude outside every plausible encoding, or one that parses to a
 * negative duration), the elapsed segment is silently omitted, the same
 * "omit rather than mislead" discipline this script already applies to
 * `effort`. This is deliberately NOT a policy on how long a dispatch is
 * allowed to run: once `startTime` is interpreted, however large the
 * resulting duration, it is rendered as-is — see the reviewer thread on
 * MR !87 (Task #83) for why an earlier draft's upper-bound cap was removed:
 * it nulled out elapsed for genuinely long-running dispatches, hiding
 * exactly the stuck/runaway anomaly this segment exists to surface.
 *
 * Wiring contract: Claude Code pipes one JSON object on stdin — `columns`
 * (available width) plus a `tasks` array, one entry per visible subagent
 * dispatch — and reads back zero or more `{"id": ..., "content": ...}` JSON
 * lines on stdout, one per task whose row this script wants to override. A
 * task whose id is NOT echoed keeps Claude Code's own default rendering.
 *
 * REQUIRED FALLBACK (the whole point of the per-task emit-or-skip shape):
 * `model` and `contextWindowSize` are populated only once Claude Core has
 * actually resolved them for that dispatch (v2.1.205+); before that they are
 * absent. Emitting a guessed/partial row for an unresolved task would be
 * actively misleading (e.g. a 0% bar that has nothing to do with the real
 * fill), so an unresolved task is skipped entirely — no output line for its
 * id — and the default rendering stands until the next tick resolves it.
 *
 * Width degradation order, since six segments will not fit a narrow panel:
 * drop effort first, then elapsed, then tokens, then truncate the task
 * label; model and the colored percentage survive to the last — they are
 * what the row is read for. See `renderTask` for the exact budget
 * arithmetic.
 *
 * Zero LLM-token runtime cost: this is pure local JSON-in/JSON-out rendering,
 * no network call, no model invocation. Plain stdlib only, no dependencies —
 * same constraint as session-hygiene.cjs / version-check.cjs.
 */

'use strict';

const fs = require('fs');

// Basic 8-color ANSI codes — safe in every terminal Claude Code itself runs
// in, and consistent with the panel's own default coloring, unlike a 256-color
// or truecolor sequence some terminals don't support.
const RESET = '\x1b[0m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const RED = '\x1b[31m';

// Thresholds are on the FILL FRACTION (tokenCount / contextWindowSize), not a
// pre-rounded percentage, so a boundary value (e.g. exactly 0.5) is decided
// once, consistently, before the display rounding below.
const YELLOW_THRESHOLD = 0.5;
const RED_THRESHOLD = 0.8;

const BAR_WIDTH = 10;
const FILLED_CHAR = '█'; // full block
const EMPTY_CHAR = '░'; // light shade

// Segment separator between text segments (task label, model, elapsed,
// tokens, effort) — the bar+percentage segment is appended after a plain
// space, not this separator, matching the row's original punctuation.
const SEP = ' · ';

// Task-label truncation bounds. DEFAULT is used only when `columns` is
// absent/invalid (no width info to degrade against); MIN/MAX bound the
// width-derived budget computed in `renderTask`.
const DESC_TRUNCATE_DEFAULT = 28; // chars, used when `columns` is absent/invalid
const DESC_TRUNCATE_MIN = 16;
const DESC_TRUNCATE_MAX = 32;

// Plausible magnitude ranges for a numeric `startTime`, used to disambiguate
// epoch milliseconds from epoch seconds defensively (the field's encoding is
// undocumented). Both ranges span roughly 2001-09-09 to 2286-11-20 in their
// respective unit, deliberately generous rather than tightly bound to "now" —
// wall-clock skew between the dispatching host and this script must not turn
// a genuinely valid value into "uninterpretable".
const MS_EPOCH_MIN = 1e12;
const MS_EPOCH_MAX = 1e13;
const S_EPOCH_MIN = 1e9;
const S_EPOCH_MAX = 1e10;

/**
 * Truncates a label to at most `maxLen` characters, appending an ellipsis
 * when truncation actually occurs so the user can tell the label is partial.
 */
function truncateLabel(label, maxLen) {
  if (label.length <= maxLen) return label;
  if (maxLen <= 1) return label.slice(0, maxLen);
  return label.slice(0, maxLen - 1) + '…';
}

/**
 * Resolves the row's task-label text, per the precedence documented above.
 * Returns the RAW (untruncated) label — truncation is applied centrally in
 * `renderTask`, once the width budget across all segments is known.
 */
function resolveTaskLabel(task) {
  if (typeof task.name === 'string' && task.name) return task.name;
  if (typeof task.description === 'string' && task.description) return task.description;
  if (typeof task.type === 'string' && task.type) return task.type;
  return 'agent';
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function colorForFill(fill) {
  if (fill >= RED_THRESHOLD) return RED;
  if (fill >= YELLOW_THRESHOLD) return YELLOW;
  return GREEN;
}

function buildBar(fill) {
  const clamped = Math.max(0, Math.min(1, fill));
  const filledCells = Math.round(clamped * BAR_WIDTH);
  return FILLED_CHAR.repeat(filledCells) + EMPTY_CHAR.repeat(BAR_WIDTH - filledCells);
}

/**
 * Resolves `startTime` (undocumented encoding — see the header comment) to
 * an epoch-milliseconds timestamp, or `null` when it cannot be interpreted
 * defensively as one of the plausible encodings.
 */
function resolveStartMs(startTime) {
  if (typeof startTime === 'number' && Number.isFinite(startTime)) {
    if (startTime >= MS_EPOCH_MIN && startTime < MS_EPOCH_MAX) return startTime;
    if (startTime >= S_EPOCH_MIN && startTime < S_EPOCH_MAX) return startTime * 1000;
    return null; // implausible magnitude for either epoch-ms or epoch-s
  }
  if (typeof startTime === 'string' && startTime) {
    const parsed = Date.parse(startTime);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/**
 * Computes elapsed milliseconds from `startTime` to `nowMs`, or `null` when
 * `startTime` is absent, unparseable, or the resulting duration is negative
 * (the one case that genuinely "cannot be interpreted" as elapsed time,
 * e.g. clock skew between the dispatching host and this script) — the
 * caller must then omit the elapsed segment entirely rather than render it.
 * Deliberately NOT capped at any upper bound: a large-but-positive duration
 * is a correctly interpreted value, not an uninterpretable one, and is
 * exactly the long-running/stuck-dispatch case this segment exists to
 * surface (see the header comment and MR !87's reviewer thread).
 */
function computeElapsedMs(startTime, nowMs) {
  const startMs = resolveStartMs(startTime);
  if (startMs === null) return null;
  const elapsed = nowMs - startMs;
  if (!Number.isFinite(elapsed) || elapsed < 0) return null;
  return elapsed;
}

/**
 * Renders elapsed milliseconds compactly: "45s", "3m12s", "1h04m" — a glance
 * surface, not raw integers.
 */
function formatElapsed(elapsedMs) {
  const pad2 = (n) => String(n).padStart(2, '0');
  const totalSeconds = Math.floor(elapsedMs / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  if (totalSeconds < 3600) {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}m${pad2(s)}s`;
  }
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  return `${h}h${pad2(m)}m`;
}

/**
 * Renders a token count human-readably: "420", "88k", "1.4M" — a glance
 * surface, not a raw integer.
 */
function formatTokenCount(n) {
  if (n < 1000) return String(n);
  if (n < 1e6) {
    const k = n / 1000;
    return (k < 10 ? k.toFixed(1) : String(Math.round(k))) + 'k';
  }
  const m = n / 1e6;
  return (m < 10 ? m.toFixed(1) : String(Math.round(m))) + 'M';
}

/**
 * Renders one task's row content, or null when the fallback applies (model
 * or contextWindowSize not yet resolved) — the caller must then emit nothing
 * for that task's id.
 */
function renderTask(task, columns, nowMs) {
  const model = task.model;
  const contextWindowSize = task.contextWindowSize;
  if (typeof model !== 'string' || model === '') return null;
  if (typeof contextWindowSize !== 'number' || !(contextWindowSize > 0)) return null;

  const rawLabel = resolveTaskLabel(task);
  const tokenCount = typeof task.tokenCount === 'number' && task.tokenCount >= 0 ? task.tokenCount : 0;
  const fill = tokenCount / contextWindowSize;
  const pct = Math.round(Math.max(0, Math.min(1, fill)) * 100);
  const color = colorForFill(fill);
  const bar = buildBar(fill);
  const barSegment = `[${bar}] ${pct}%`;

  const tokensStr = formatTokenCount(tokenCount);
  const elapsedMs = computeElapsedMs(task.startTime, nowMs);
  const elapsedStr = elapsedMs === null ? null : formatElapsed(elapsedMs);
  // effort (v2.1.214+) is absent whenever a dispatch inherits it from the
  // parent session rather than an agent-def pinning it explicitly — which is
  // every dispatch in this repository today (see the header comment). Omit
  // the segment entirely rather than render an empty/placeholder value.
  const hasEffort = task.effort !== undefined && task.effort !== null && task.effort !== '';
  const effortStr = hasEffort ? String(task.effort) : null;

  if (typeof columns !== 'number' || !(columns > 0)) {
    // No width info: keep every resolved segment, fixed default label budget.
    const label = truncateLabel(rawLabel, DESC_TRUNCATE_DEFAULT);
    const parts = [label, model];
    if (elapsedStr !== null) parts.push(elapsedStr);
    parts.push(tokensStr);
    if (effortStr !== null) parts.push(effortStr);
    return `${parts.join(SEP)} ${color}${barSegment}${RESET}`;
  }

  // Fixed cost: label↔model separator + model + space-before-bar + bar
  // segment. Model and the colored bar/percentage never degrade.
  const fixedOverhead = SEP.length + model.length + 1 + barSegment.length;

  const requiredAt = (labelLen, incElapsed, incTokens, incEffort) => {
    let total = fixedOverhead + labelLen;
    if (incElapsed && elapsedStr !== null) total += SEP.length + elapsedStr.length;
    if (incTokens) total += SEP.length + tokensStr.length;
    if (incEffort && effortStr !== null) total += SEP.length + effortStr.length;
    return total;
  };

  // Degradation order: drop effort first, then elapsed, then tokens — each
  // check is against the task label's MINIMUM budget, so a segment is only
  // dropped when even the shortest legible label wouldn't otherwise fit
  // alongside it.
  let includeEffort = effortStr !== null;
  if (includeEffort && requiredAt(DESC_TRUNCATE_MIN, true, true, true) > columns) {
    includeEffort = false;
  }
  let includeElapsed = elapsedStr !== null;
  if (includeElapsed && requiredAt(DESC_TRUNCATE_MIN, true, true, includeEffort) > columns) {
    includeElapsed = false;
  }
  let includeTokens = true;
  if (requiredAt(DESC_TRUNCATE_MIN, includeElapsed, true, includeEffort) > columns) {
    includeTokens = false;
  }

  let used = fixedOverhead;
  if (includeElapsed) used += SEP.length + elapsedStr.length;
  if (includeTokens) used += SEP.length + tokensStr.length;
  if (includeEffort) used += SEP.length + effortStr.length;
  const labelBudget = Math.max(DESC_TRUNCATE_MIN, Math.min(DESC_TRUNCATE_MAX, columns - used));
  const label = truncateLabel(rawLabel, labelBudget);

  const parts = [label, model];
  if (includeElapsed) parts.push(elapsedStr);
  if (includeTokens) parts.push(tokensStr);
  if (includeEffort) parts.push(effortStr);
  return `${parts.join(SEP)} ${color}${barSegment}${RESET}`;
}

function main() {
  let payload;
  try {
    payload = JSON.parse(readStdin());
  } catch {
    return; // malformed/absent input: emit nothing, every row keeps its default rendering
  }

  const tasks = payload && Array.isArray(payload.tasks) ? payload.tasks : [];
  const columns = payload && typeof payload.columns === 'number' ? payload.columns : undefined;
  const nowMs = Date.now();
  const lines = [];
  for (const task of tasks) {
    if (!task || (task.id === undefined || task.id === null)) continue;
    const content = renderTask(task, columns, nowMs);
    if (content === null) continue; // fallback: unresolved model/contextWindowSize
    lines.push(JSON.stringify({ id: task.id, content }));
  }

  if (lines.length > 0) {
    process.stdout.write(lines.join('\n') + '\n');
  }
}

try {
  main();
} catch {
  // Fail silent on any unexpected error, same discipline as the other hooks
  // here: a broken renderer must never break or block the panel.
}
process.exit(0);
