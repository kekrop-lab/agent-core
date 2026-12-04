// tests/lib/slow-clock.cjs — a preload (`node -r`) that makes every in-process clock of the test run SLOW: Date.now, performance.now,
// process.hrtime (and its bigint form) and process.cpuUsage report FACTOR times the real elapsed time. It simulates a host that is
// FACTOR times slower than the one the test was tuned on, deterministically (a CPU-hogging neighbour is not repeatable), so a test
// that bounds work by a wall-clock ceiling fails here and a test that checks the work itself does not. Node core only.

'use strict';

const FACTOR = 20;

const realNow = Date.now.bind(Date);
const realPerf = performance.now.bind(performance);
const realHrBig = process.hrtime.bigint;
const realCpu = process.cpuUsage.bind(process);
const t0 = realNow();
const p0 = realPerf();
const h0 = realHrBig();
const c0 = realCpu();

Date.now = () => t0 + (realNow() - t0) * FACTOR;
performance.now = () => p0 + (realPerf() - p0) * FACTOR;
const bigNow = () => h0 + (realHrBig() - h0) * BigInt(FACTOR);
process.hrtime = function hrtime(prev) {
  const n = bigNow();
  const cur = [Number(n / 1000000000n), Number(n % 1000000000n)];
  if (prev === undefined) return cur;
  const ns = (BigInt(cur[0]) - BigInt(prev[0])) * 1000000000n + BigInt(cur[1] - prev[1]);
  return [Number(ns / 1000000000n), Number(ns % 1000000000n)];
};
process.hrtime.bigint = bigNow;
process.cpuUsage = function cpuUsage(prev) {
  const c = realCpu();
  const cur = { user: c0.user + (c.user - c0.user) * FACTOR, system: c0.system + (c.system - c0.system) * FACTOR };
  return prev === undefined ? cur : { user: cur.user - prev.user, system: cur.system - prev.system };
};
