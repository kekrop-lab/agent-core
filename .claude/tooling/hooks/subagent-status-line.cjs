#!/usr/bin/env node
// VENDORED from agent-core@v1.10.0 — do not edit here; open a task in agent-core
/*
 * subagentStatusLine renderer (Claude Code >= 2.1.205) — a per-task command
 * that overrides the default subagent panel row with role, resolved model,
 * effort and a colored context-window fill bar.
 *
 * Role label source (Task #79, "Correction (review round 1)"): the payload
 * carries NO subagent_type field. The label is `name` when the dispatching
 * call passed an explicit `name`, else a truncated `description` (dispatch
 * descriptions in this ecosystem name the role, e.g. "Coder: Task #78
 * impl"), else the always-present `type` as the last resort — see
 * `resolveRole` below for the exact precedence and truncation budget.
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

// Role-label resolution (Task #79, "Correction (review round 1)"): the payload
// carries NO subagent_type — every panel task has `type === "local_agent"`,
// `agentType` is never included, and `name` is populated only when the
// dispatching call passed an explicit `name` parameter. Resolution order is
// therefore: `name` when present; else a truncated `description` (dispatch
// descriptions in this ecosystem name the role, e.g. "Coder: Task #78 impl");
// else `type` as the last, always-present resort. `task.type` is deliberately
// NOT tried before `description` — it is constant ("local_agent") across every
// row and would never distinguish one dispatch from another.
const DESC_TRUNCATE_DEFAULT = 28; // chars, used when `columns` is absent/invalid
const DESC_TRUNCATE_MIN = 16;
const DESC_TRUNCATE_MAX = 32;
// Rough reservation for " · model · effort · [bar] NN%" (a long model id plus
// the fixed-width bar and percentage) so the description doesn't starve the
// rest of the row on a narrow panel; deliberately approximate, not exact.
const DESC_TRUNCATE_OVERHEAD = 40;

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
 * Picks the description truncation budget from the available panel width
 * (`columns`, from the top-level payload), clamped to a sane range — used
 * "if practical": an absent/invalid `columns` falls back to a fixed default
 * rather than guessing.
 */
function descriptionBudget(columns) {
  if (typeof columns !== 'number' || !(columns > 0)) return DESC_TRUNCATE_DEFAULT;
  const budget = columns - DESC_TRUNCATE_OVERHEAD;
  return Math.max(DESC_TRUNCATE_MIN, Math.min(DESC_TRUNCATE_MAX, budget));
}

/**
 * Resolves the row's role label per the precedence documented above.
 */
function resolveRole(task, columns) {
  if (typeof task.name === 'string' && task.name) return task.name;
  if (typeof task.description === 'string' && task.description) {
    return truncateLabel(task.description, descriptionBudget(columns));
  }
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
 * Renders one task's row content, or null when the fallback applies (model
 * or contextWindowSize not yet resolved) — the caller must then emit nothing
 * for that task's id.
 */
function renderTask(task, columns) {
  const model = task.model;
  const contextWindowSize = task.contextWindowSize;
  if (typeof model !== 'string' || model === '') return null;
  if (typeof contextWindowSize !== 'number' || !(contextWindowSize > 0)) return null;

  const role = resolveRole(task, columns);
  const tokenCount = typeof task.tokenCount === 'number' && task.tokenCount >= 0 ? task.tokenCount : 0;
  const fill = tokenCount / contextWindowSize;
  const pct = Math.round(Math.max(0, Math.min(1, fill)) * 100);
  const color = colorForFill(fill);
  const bar = buildBar(fill);

  const labelParts = [role, model];
  // effort is v2.1.214+ and absent when inherited from the parent session —
  // omit the segment entirely rather than rendering an empty/placeholder one.
  if (task.effort !== undefined && task.effort !== null && task.effort !== '') {
    labelParts.push(String(task.effort));
  }

  return `${labelParts.join(' · ')} ${color}[${bar}] ${pct}%${RESET}`;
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
  const lines = [];
  for (const task of tasks) {
    if (!task || (task.id === undefined || task.id === null)) continue;
    const content = renderTask(task, columns);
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
