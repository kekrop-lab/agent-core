#!/usr/bin/env node
/*
 * scripts/check-core-budget.cjs — Task #714: a mechanical size ceiling for every core this repository
 * ships, so the cores cannot silently regrow (the contract documents grew by half in a month with
 * nothing measuring them; a rationale-word detector proved too weak to gate, a size budget is the gate).
 *
 * Measures, per core, CHARACTERS (Unicode code points of the LF-normalised text) and a token ESTIMATE
 * (chars / tokenRatio, ratio stated in the budget file — an estimate for human reading only; the gate is
 * on characters). Which texts are "the cores" is defined once in scripts/core-texts.cjs.
 *
 * Budgets live in scripts/core-budgets.json: { "tokenRatio": N, "budgets": { "<core>": maxChars } }.
 * Initial values are the sizes at the time the check landed, so it is green on day one; the Tasks that
 * shrink a core lower its number. RAISING a number is allowed only as an explicit edit of that file in the
 * same merge request as the growth — there is no other override, flag or environment switch.
 *
 * Fails (exit 1) when a core exceeds its budget, when a core has no budget entry, or when a budget entry
 * names no core (a stale line would otherwise silently stop gating). Exit 2 = unusable input.
 *
 * TOOL TEXTS (Task #723) — the same file also budgets the texts rules move into when they leave the cores:
 *   "toolPayloads"          { served|<role>: maxChars } — size of the tools/list payload per role
 *   "maxToolDescription"    HARD cap for ONE tool's description, fixed at 2048 — Claude Code's own truncation point, so
 *                           the number is not ours to raise. No per-tool exception exists: a "namedToolDescriptions"
 *                           key in the budgets file, or any other value here, fails the check.
 *   "maxHookText"           ceiling for ONE hook hint/refusal text; "namedHookTexts" { key: chars } likewise
 * What is measured, and how dynamic hook texts are handled, is in scripts/tool-text-measure.cjs's header.
 * Same rule as the cores: a raise is an explicit edit of scripts/core-budgets.json in the same MR.
 *
 * Usage: node scripts/check-core-budget.cjs [--repo-root <dir>]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { coreTexts, repoRootFromArgv } = require('./core-texts.cjs');
const { measureTools, hookTexts } = require('./tool-text-measure.cjs');

// Claude Code silently truncates a tool description at this length; a longer one loses its tail unseen.
const DESCRIPTION_HARD_CAP = 2048;
const RAISE = 'Shrink it, or raise the number in scripts/core-budgets.json in this same merge request.';

function checkPositive(cfg, key, problems) {
  if (!Number.isInteger(cfg[key]) || cfg[key] <= 0) { problems.push(`scripts/core-budgets.json: "${key}" must be a positive integer`); return false; }
  return true;
}

// Compares measured { name: chars } against a single-text ceiling plus the named exceptions.
function checkCeiling(what, measured, ceiling, named, namedKey, problems) {
  for (const [name, chars] of Object.entries(measured)) {
    const allowed = Object.prototype.hasOwnProperty.call(named, name) ? named[name] : ceiling;
    if (chars > allowed) {
      problems.push(`${what} "${name}": ${chars} chars exceeds ${allowed === ceiling ? 'the ceiling' : 'its named entry'} of ${allowed}. ${RAISE}`);
    }
  }
  for (const [name, chars] of Object.entries(named)) {
    if (!Number.isInteger(chars) || chars <= 0) problems.push(`"${namedKey}" entry "${name}" must be a positive integer`);
    else if (!Object.prototype.hasOwnProperty.call(measured, name)) problems.push(`"${namedKey}" entry "${name}" names no ${what} (stale — remove it)`);
    else if (measured[name] <= ceiling) problems.push(`"${namedKey}" entry "${name}" is now within the ceiling (${measured[name]} <= ${ceiling}) — remove the entry`);
  }
}

// Tool descriptions have a hard cap and no exception mechanism: the limit is Claude Code's, not ours.
function checkDescriptionCap(cfg, descriptions, problems) {
  if (cfg.maxToolDescription !== DESCRIPTION_HARD_CAP) {
    problems.push(`scripts/core-budgets.json: "maxToolDescription" must be exactly ${DESCRIPTION_HARD_CAP} (Claude Code's truncation point; it cannot be raised or lowered here), got ${JSON.stringify(cfg.maxToolDescription)}`);
  }
  if (Object.prototype.hasOwnProperty.call(cfg, 'namedToolDescriptions')) {
    problems.push('scripts/core-budgets.json: "namedToolDescriptions" is not allowed — tool descriptions have a hard cap of ' + DESCRIPTION_HARD_CAP + ' chars with no per-tool exception; remove the key and shorten the description');
  }
  for (const [name, chars] of Object.entries(descriptions)) {
    if (chars > DESCRIPTION_HARD_CAP) problems.push(`tool description "${name}": ${chars} chars exceeds the hard limit of ${DESCRIPTION_HARD_CAP} (Claude Code truncates beyond it; no exception is possible). Shorten it.`);
  }
}

function checkToolTexts(root, cfg, problems, lines) {
  const { payloads, descriptions } = measureTools(root);
  const texts = hookTexts(root);
  const budgets = cfg.toolPayloads;
  if (!budgets || typeof budgets !== 'object') {
    problems.push('scripts/core-budgets.json: no "toolPayloads" object');
  } else {
    for (const [k, chars] of Object.entries(payloads)) {
      const max = budgets[k];
      if (!Number.isInteger(max) || max <= 0) { problems.push(`tools:${k}: no valid "toolPayloads" budget (add a positive integer)`); continue; }
      lines.push(`${chars > max ? 'OVER' : 'ok  '} ${('tools:' + k).padEnd(18)} ${String(chars).padStart(6)} / ${String(max).padStart(6)} chars (tools/list payload)`);
      if (chars > max) problems.push(`tools:${k}: tools/list payload ${chars} chars exceeds its budget of ${max} by ${chars - max}. ${RAISE}`);
    }
    for (const k of Object.keys(budgets)) if (!(k in payloads)) problems.push(`"toolPayloads" entry "${k}" names no role payload (stale — remove it)`);
  }
  checkDescriptionCap(cfg, descriptions, problems);
  const okH = checkPositive(cfg, 'maxHookText', problems);
  if (okH) checkCeiling('hook text', texts, cfg.maxHookText, cfg.namedHookTexts || {}, 'namedHookTexts', problems);
  const maxOf = (o) => Math.max(0, ...Object.values(o));
  lines.push(`     tool descriptions: ${Object.keys(descriptions).length}, largest ${maxOf(descriptions)} (hard cap ${DESCRIPTION_HARD_CAP}); hook texts: ${Object.keys(texts).length}, largest ${maxOf(texts)} (ceiling ${cfg.maxHookText})`);
}

function main(argv) {
  const { root, rest } = repoRootFromArgv(argv);
  if (rest.length) throw new Error(`unknown argument: ${rest[0]}`);
  const budgetFile = path.join(root, 'scripts', 'core-budgets.json');
  const cfg = JSON.parse(fs.readFileSync(budgetFile, 'utf8'));
  if (!(cfg.tokenRatio > 0)) throw new Error(`${budgetFile}: "tokenRatio" must be a positive number`);
  if (!cfg.budgets || typeof cfg.budgets !== 'object') throw new Error(`${budgetFile}: no "budgets" object`);

  const problems = [];
  const lines = [];
  const seen = new Set();
  for (const c of coreTexts(root)) {
    seen.add(c.label);
    const chars = Array.from(c.text).length;
    const tokens = Math.round(chars / cfg.tokenRatio);
    const max = cfg.budgets[c.label];
    if (!Number.isInteger(max) || max <= 0) {
      problems.push(`${c.label}: no valid budget in scripts/core-budgets.json (add a positive integer)`);
      continue;
    }
    const status = chars > max ? 'OVER' : 'ok';
    lines.push(`${status.padEnd(4)} ${c.label.padEnd(12)} ${String(chars).padStart(6)} / ${String(max).padStart(6)} chars (~${tokens} tokens @ ${cfg.tokenRatio} chars/token)`);
    if (chars > max) {
      problems.push(`${c.label}: ${chars} chars exceeds its budget of ${max} by ${chars - max}. ` +
        'Shrink the core, or raise the number in scripts/core-budgets.json in this same merge request.');
    }
  }
  for (const k of Object.keys(cfg.budgets)) {
    if (!seen.has(k)) problems.push(`budget entry "${k}" names no core (stale — remove it)`);
  }
  checkToolTexts(root, cfg, problems, lines);
  process.stdout.write(lines.join('\n') + '\n');
  if (problems.length) {
    process.stderr.write('core size budget violated:\n  ' + problems.join('\n  ') + '\n');
    return 1;
  }
  process.stdout.write('OK: every core is within its size budget\n');
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  process.stderr.write(`ERROR: ${e.message}\n`);
  process.exitCode = 2;
}
