// tests/lib/cost-ratio.cjs -- the cost ratio of a scale case: the work of one run of n units against the work of k runs of n/k units,
// the same total size. Linear work gives about 1, work that grows with the square of the input gives about k. Node core only.
//
// Why this and not "k times the units cost less than a bound times the time of the small run" (the first form of the case, which
// failed on an idle host once in about ten runs, 24.2 to 29.8 against 24): the CPU clock of the host ticks in steps of about 16 ms
// on Windows, so a small run of 60 ms is read to within a quarter of itself, and the least of several small runs is the one the
// clock read short, which biases the ratio upward without any change in the work. Here the small side is the SUM of k runs, so the
// step of the clock is a few percent of it and the errors of the k runs average out; the least of `rounds` rounds on each side
// then cancels a stall (a collection, a competing process) in one round. The two sides of a round run one after the other, so a
// change of load moves both.
//
// measure(m) is a function that returns (a promise of) the CPU time, in microseconds, of one run of m units.

'use strict';

async function costRatio(measure, n, k, rounds) {
  if (!Number.isInteger(n) || !Number.isInteger(k) || n % k !== 0) throw new RangeError(`n ${n} must be a whole multiple of k ${k}`);
  if (!Number.isInteger(rounds) || rounds < 1) throw new RangeError(`rounds ${rounds} must be a positive integer`);
  let whole = Infinity;
  let parts = Infinity;
  for (let r = 0; r < rounds; r++) {
    whole = Math.min(whole, await measure(n));
    let sum = 0;
    for (let i = 0; i < k; i++) sum += await measure(n / k);
    parts = Math.min(parts, sum);
  }
  // A clock that read no time at all on one side would make the ratio 0 or Infinity, a number that says nothing: refuse it.
  if (!(whole > 0) || !(parts > 0)) throw new RangeError(`no CPU time read: ${whole} us for ${n} units, ${parts} us for ${k} runs of ${n / k}`);
  return { ratio: whole / parts, whole, parts };
}

module.exports = { costRatio };
