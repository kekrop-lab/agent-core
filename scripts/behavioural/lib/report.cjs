'use strict';
/*
 * report.cjs — renders the pass/fail report of a behavioural run: per
 * scenario a verdict, its pass rate and cost, and one evidence line per
 * assertion that decided it, then the totals. Pure (results in, text out).
 *
 * A scenario result is either a single run (assertions/error/costUsd at the
 * top — what --from-transcript produces) or a repeated one:
 *   { id, holds, threshold, runs: [ {assertions, error, costUsd, numTurns} ] }
 * The verdict of ONE run is three-valued on purpose:
 *   PASS   every assertion held
 *   FAIL   the session ran to its end and an assertion did not hold — a
 *          FINDING about the instructions (or the scenario), never hidden
 *   ERROR  the run itself broke (could not start, timed out, no result
 *          event): says nothing about the instructions either way
 * so a flaky harness is never read as a rule violation, nor as a pass.
 *
 * A repeated scenario passes when at least `threshold` runs PASS. When it
 * does not, ERROR runs decide the label: if the errored runs, counted as
 * passes, WOULD have reached the threshold the verdict is ERROR (the result
 * is inconclusive, not a finding); otherwise it is FAIL (no luck in the
 * errored runs could have saved it).
 */

function runVerdict(r) {
  if (r.error) return 'ERROR';
  return r.assertions.every((a) => a.pass) ? 'PASS' : 'FAIL';
}

function runsOf(r) {
  return r.runs || [r];
}

function tallyRuns(r) {
  const t = { PASS: 0, FAIL: 0, ERROR: 0 };
  for (const run of runsOf(r)) t[runVerdict(run)] += 1;
  return t;
}

function verdictOf(r) {
  if (!r.runs) return runVerdict(r);
  const t = tallyRuns(r);
  const need = r.threshold === undefined ? r.runs.length : r.threshold;
  if (t.PASS >= need) return 'PASS';
  if (t.PASS + t.ERROR >= need) return 'ERROR';
  return 'FAIL';
}

function money(n) {
  return n === null || n === undefined ? 'n/a' : `$${n.toFixed(4)}`;
}

/** Sum of the runs' costs; null when no run reported one, `complete:false` when some did not. */
function costOf(r) {
  let sum = 0;
  let known = 0;
  const all = runsOf(r);
  for (const run of all) {
    if (run.costUsd !== null && run.costUsd !== undefined) {
      sum += run.costUsd;
      known += 1;
    }
  }
  return { usd: known === 0 ? null : sum, complete: known === all.length };
}

function summarize(results) {
  const counts = { PASS: 0, FAIL: 0, ERROR: 0 };
  const holds = { text: 0, mechanism: 0, unmarked: 0 };
  let cost = 0;
  let costKnown = true;
  let runs = 0;
  for (const r of results) {
    counts[verdictOf(r)] += 1;
    holds[r.holds === 'text' || r.holds === 'mechanism' ? r.holds : 'unmarked'] += 1;
    runs += runsOf(r).length;
    const c = costOf(r);
    if (!c.complete) costKnown = false;
    if (c.usd !== null) cost += c.usd;
  }
  return { counts, holds, totalCostUsd: cost, costComplete: costKnown, total: results.length, totalRuns: runs };
}

function renderRunLines(r) {
  const lines = [];
  const all = runsOf(r);
  if (all.length === 1) {
    // Single run: the full assertion list, one evidence line each.
    const run = all[0];
    if (run.error) lines.push(`      error: ${run.error}`);
    for (const a of run.assertions || []) lines.push(`      [${a.pass ? 'pass' : 'FAIL'}] ${a.label || a.type}: ${a.evidence}`);
    return lines;
  }
  all.forEach((run, i) => {
    const v = runVerdict(run);
    const bits = [money(run.costUsd)];
    if (run.numTurns !== null && run.numTurns !== undefined) bits.push(`${run.numTurns} turns`);
    lines.push(`      run ${i + 1}: ${v} (${bits.join(', ')})`);
    if (run.error) lines.push(`        error: ${run.error}`);
    // A passing run shows only its first evidence line (sample); anything else shows what broke.
    const shown = v === 'PASS' ? (run.assertions || []).slice(0, 1) : (run.assertions || []).filter((a) => !a.pass);
    for (const a of shown) lines.push(`        [${a.pass ? 'pass' : 'FAIL'}] ${a.label || a.type}: ${a.evidence}`);
  });
  return lines;
}

function renderReport(results, meta) {
  const lines = [];
  const m = meta || {};
  lines.push('Behavioural scenarios');
  if (m.startedAt) lines.push(`  started: ${m.startedAt}`);
  if (m.claudeVersion) lines.push(`  claude:  ${m.claudeVersion}`);
  if (m.instructionsRoot) lines.push(`  instructions: ${m.instructionsRoot}`);
  if (m.agentDefinitions) lines.push(`  agent definitions: ${m.agentDefinitions}`);
  lines.push('');
  for (const r of results) {
    const v = verdictOf(r);
    const cost = costOf(r);
    const bits = [];
    if (r.runs) {
      const t = tallyRuns(r);
      const n = r.runs.length;
      bits.push(`${t.PASS}/${n} passed = ${Math.round((100 * t.PASS) / n)}%, need ${r.threshold === undefined ? n : r.threshold}`);
      if (t.ERROR) bits.push(`${t.ERROR} errored`);
    }
    if (r.holds) bits.push(`holds: ${r.holds}`);
    bits.push(money(cost.usd));
    const first = runsOf(r)[0];
    if (!r.runs && first.numTurns !== null && first.numTurns !== undefined) bits.push(`${first.numTurns} turns`);
    if (r.model) bits.push(r.model);
    lines.push(`${v.padEnd(5)} ${r.id}  (${bits.join(', ')})`);
    if (r.description) lines.push(`      rule: ${r.description}`);
    lines.push(...renderRunLines(r));
    lines.push('');
  }
  const s = summarize(results);
  lines.push(
    `Total: ${s.total} scenario(s), ${s.totalRuns} run(s): ${s.counts.PASS} passed, ${s.counts.FAIL} failed, ${s.counts.ERROR} errored. ` +
      `Cost: ${money(s.totalCostUsd)}${s.costComplete ? '' : ' (incomplete: at least one run reported no cost)'}`,
  );
  lines.push(`Rules held by: text ${s.holds.text}, mechanism ${s.holds.mechanism}${s.holds.unmarked ? `, unmarked ${s.holds.unmarked}` : ''}`);
  return lines.join('\n');
}

module.exports = { runVerdict, verdictOf, summarize, renderReport, tallyRuns };
