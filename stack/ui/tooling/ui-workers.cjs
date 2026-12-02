// ui-workers.cjs — the worker count of the browser work of the UI layers and the pool that runs it (facts UI-LAY-8 to UI-LAY-11).
// The board lookup, the screenshot compare and the accessibility scan (web and React Native alike) open their stories and screens
// with up to `UI_RENDER_WORKERS` pages of one browser; this module is the one place that reads the count and the one place that
// schedules the work, so the three scripts cannot differ in either. Not a command: it is required. Node core only.

'use strict';

const VARIABLE = 'UI_RENDER_WORKERS';
const DEFAULT_WORKERS = 4;
const MAX_WORKERS = 8;

// UI-LAY-8, UI-LAY-11: the count from the environment. Unset or empty is the default; anything but a whole number of decimal
// digits from 1 to 8 throws `ErrorClass` (the usage error of the calling script, exit 2) naming the variable and the value, so a
// script calls this before it starts a browser or writes a file.
function readWorkerCount(env, ErrorClass) {
  const raw = env[VARIABLE];
  if (raw === undefined || raw === '') return DEFAULT_WORKERS;
  const n = /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > MAX_WORKERS) {
    throw new ErrorClass(`${VARIABLE} ${JSON.stringify(raw)} is not a whole number from 1 to ${MAX_WORKERS}`);
  }
  return n;
}

// UI-LAY-9, UI-LAY-10: runs `fn(index, worker)` for the indexes 0..count-1 with at most `workers` calls in flight and returns the
// results by index, so the order of the results is the serial order whatever order the calls finished in. The items are taken in
// index order, one per free worker, and a worker runs one item at a time (`worker` is its number from 0, the page it owns).
// After the first failure no new item is started and the ones in flight finish; the error thrown is the one of the failed item
// with the lowest index, which is the one the serial run would have reached first: every item below a failed index was started
// before it, so it has finished by then.
async function runPool(count, workers, fn) {
  const results = new Array(count);
  const failures = [];
  let next = 0;
  const loop = async (worker) => {
    while (failures.length === 0 && next < count) {
      const i = next++;
      try {
        results[i] = await fn(i, worker);
      } catch (e) {
        failures.push({ i, e });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(workers, count) }, (_, w) => loop(w)));
  if (failures.length > 0) throw failures.reduce((a, b) => (b.i < a.i ? b : a)).e;
  return results;
}

module.exports = { VARIABLE, DEFAULT_WORKERS, MAX_WORKERS, readWorkerCount, runPool };
