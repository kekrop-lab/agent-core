// tests/lib/cost-ratio-rows.cjs -- the table form of a linear-time guard: for each row, an input that is `units` repetitions of one
// shape and a read of it, judged by the cost ratio of tests/lib/cost-ratio.cjs (the CPU time of one run of N units against the sum of 8
// runs of N/8 units, the least of 3 rounds, bound 2.5; a row whose ratio lands at or above the bound is measured again, up to 3 more times, and judged by the lowest ratio of the attempts) and never by a time in milliseconds, which a loaded host moves by a factor of
// 10 and more. Node core only.
//
// Why the re-measure: on a loaded single runner one stalled stretch can hold every round of one attempt high (2.55 against 2.5 was seen in
// CI on a linear row). Work that is really quadratic gives about 8 on every attempt, so the lowest of several attempts still fails it,
// while a stall that passes between attempts no longer fails a linear row. The bound is not raised and no time in ms is read.
//
// The size N of a row is chosen so that the 8 small runs of N/8 units add up to at least 150 ms on the idle host that wrote the row:
// about ten times the step of the CPU clock (15.6 ms on Windows), so the step is a few percent of each side. A smaller N reads the
// clock's step and not the work.
//
// A row is { label, n, reps, build(units) -> input, work(input) -> answer (or a promise of one), expected(units) -> answer }. The answer is checked at N and at N/8,
// so a guard never passes on a read that stopped early. A read that costs a few nanoseconds a unit would need a string of millions of
// characters to reach 150 ms, and a string that size costs more per unit than a small one (memory, not the work): such a row keeps N small
// and reads the same input `reps` times in each run, which leaves the ratio of the work of N units to that of N/8 units as it is.
//
// A row whose work compiles a regex (or any other artefact the engine caches) built from its input must make that source unique per run,
// on both the big and the small sides. V8 caches a compiled regex by its source and drops the cache on a full GC, so with a repeated
// source one side pays the compile and the other does not, and the ratio is skewed: seen in CI as 3.7-4.0 against the bound 2.5, and
// reproduced as 5.9-8.0 under a 48 MB heap. Example: the salted row in tests/lib/ui-web-stylelint-config-cost-cases.cjs (Task #1257).
//
// V8 does not compile a regex above roughly 20 KB of source to native code, so the cost of a pattern built from the input can jump when
// it crosses that size (found in Task #1254): keep it in mind when a row grows N.

'use strict';

const { costRatio } = require('./cost-ratio.cjs');

const BOUND = 2.5;
const PARTS = 8;
const ROUNDS = 3;
const RETRIES = 3;

const cpu = () => { const c = process.cpuUsage(); return c.user + c.system; };
// The head of an answer, for a message: an answer of a million characters is never printed whole.
const head = (s) => { const t = typeof s === 'string' ? s : JSON.stringify(s); return t.length > 80 ? `${t.slice(0, 80)}... (${t.length} chars)` : t; };

// `prefix` is the fact ids a row's labels start with (a label names the facts it pins); `check` is the one of tests/lib/ui-assert.cjs.
async function ratioRows(rows, prefix, check) {
  for (const { label, n, reps = 1, build, work, expected } of rows) {
    const answers = new Map();
    const measure = async (units) => {
      const input = build(units);
      const c0 = cpu();
      let out;
      try { for (let i = 0; i < reps; i++) out = await work(input); } catch (e) { out = `${e && e.name}: ${e && e.message}`; }
      const us = cpu() - c0;
      answers.set(units, typeof out === 'string' ? out : JSON.stringify(out));
      return us;
    };
    let best = await costRatio(measure, n, PARTS, ROUNDS);
    // Only a row at or above the bound is measured again; the best attempt is the one judged.
    for (let a = 0; a < RETRIES && best.ratio >= BOUND; a++) {
      const again = await costRatio(measure, n, PARTS, ROUNDS);
      if (again.ratio < best.ratio) best = again;
    }
    const { ratio, whole, parts } = best;
    for (const units of [n, n / PARTS]) {
      check(`${prefix} ${label}: the answer for ${units} units`, answers.get(units) === expected(units), `got ${head(answers.get(units))}, expected ${head(expected(units))}`);
    }
    check(`${prefix} ${label}: ${n} units cost less than ${BOUND} times the CPU time of ${PARTS} runs of ${n / PARTS} units`, ratio < BOUND, `ratio ${ratio.toFixed(2)} (${whole} us against ${parts} us)`);
  }
}

module.exports = { ratioRows, BOUND, PARTS, ROUNDS, RETRIES };
