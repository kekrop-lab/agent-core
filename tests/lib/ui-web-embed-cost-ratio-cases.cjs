// tests/lib/ui-web-embed-cost-ratio-cases.cjs -- the cases of the cost ratio that judges the scale case of tests/ui-web-embed.test.sh (fact
// UI-WEB-209: the work of `convert` is bounded by the size of the input). The ratio (tests/lib/cost-ratio.cjs) is run on COSTS WRITTEN IN
// THE CASE, never on a clock, so a case never flakes: linear work stays below the bound of the scale case (2.5) with a clock that ticks in
// big steps and with a stall in one round, and work that grows with the square of the input (a scan of the file per copy) stays above it.
// Node core only.

'use strict';

const { check, eq, finish } = require('./ui-assert.cjs');
const { costRatio } = require('./cost-ratio.cjs');

// The bound of the scale case (tests/lib/ui-web-embed-convert-scale-cases.cjs): UI-WEB-209 holds when the ratio is below it.
const BOUND = 2.5;
const N = 16000;
const K = 8;
const ROUNDS = 3;
// The step of the CPU clock of a host (Windows reads it in steps of 15.625 ms).
const STEP = 15625;

(async () => {
  const run = (cost) => costRatio(async (m) => cost(m), N, K, ROUNDS);

  const linear = await run((m) => m * 30);
  eq('UI-WEB-209 linear work: the ratio is 1', 1, linear.ratio);
  check('UI-WEB-209 linear work is within the bound', linear.ratio < BOUND, `ratio ${linear.ratio}`);

  const square = await run((m) => m * m / 1000);
  eq('UI-WEB-209 work that grows with the square of the input: the ratio is the number of parts (8)', K, square.ratio);
  check('UI-WEB-209 a scan of the file per copy is over the bound', square.ratio >= BOUND, `ratio ${square.ratio}`);

  // Linear work with a share of a scan: 20 percent of the cost of a run of N copies is quadratic. Still within the bound; a share
  // of 80 percent is not.
  const mixed = (share) => (m) => m * 30 * (1 - share) + (m * m / N) * 30 * share;
  const light = await run(mixed(0.2));
  check('UI-WEB-209 work with a 20 percent quadratic share is within the bound', light.ratio < BOUND, `ratio ${light.ratio}`);
  const heavy = await run(mixed(0.8));
  check('UI-WEB-209 work with an 80 percent quadratic share is over the bound', heavy.ratio >= BOUND, `ratio ${heavy.ratio}`);

  // A clock that ticks in steps of 15.625 ms and reads each run once high and once low: a run of 2000 copies (60 ms) is read as 46875
  // or 62500, never as 60000. The ratio of linear work stays below the bound whichever way the small runs are read.
  for (const [name, round] of [['down', Math.floor], ['up', Math.ceil], ['alternating', null]]) {
    let calls = 0;
    const ticked = await costRatio(async (m) => {
      const exact = m * 30 / STEP;
      const rounded = round === null ? (calls++ % 2 === 0 ? Math.floor(exact) : Math.ceil(exact)) : round(exact);
      return Math.max(1, rounded) * STEP;
    }, N, K, ROUNDS);
    check(`UI-WEB-209 linear work read by a clock that ticks in steps and rounds ${name}: within the bound`, ticked.ratio < BOUND, `ratio ${ticked.ratio}`);
  }

  // A stall (a collection, a competing process) in one round: the first run of N copies and the third run of N/8 copies cost 10 times
  // their work. The least of the rounds drops both.
  let calls = 0;
  const stalled = await costRatio(async (m) => {
    calls++;
    return m * 30 * (calls === 1 || calls === 3 ? 10 : 1);
  }, N, K, ROUNDS);
  eq('UI-WEB-209 linear work with one stalled run on each side: the ratio is still 1', 1, stalled.ratio);

  // A refusal, never a number that says nothing.
  const refused = async (label, fn) => {
    let name = null;
    try { await fn(); } catch (e) { name = e && e.name; }
    eq(label, 'RangeError', name);
  };
  await refused('UI-WEB-209 a clock that reads no time is refused', () => costRatio(async () => 0, N, K, ROUNDS));
  await refused('UI-WEB-209 a size that is no multiple of the number of parts is refused', () => costRatio(async (m) => m, 10, 3, ROUNDS));
  await refused('UI-WEB-209 no rounds is refused', () => costRatio(async (m) => m, N, K, 0));

  finish('ui-web-embed cost ratio (linear work within the bound of the scale case, a scan of the file per copy over it, clock steps and one stall cancelled)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
