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
// before it, so it has finished by then. `halted` (optional) says true once no further item may start for a reason of the caller.
async function runPool(count, workers, fn, halted = () => false) {
  const results = new Array(count);
  const failures = [];
  let next = 0;
  const loop = async (worker) => {
    while (failures.length === 0 && !halted() && next < count) {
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

// UI-WEB-671, UI-WEB-672: a list of jobs that grows while it runs. `add(pos, run)` adds a job at its place in the serial order (a smaller
// `pos` is earlier) and returns it; `lower(job, pos)` moves it to an earlier place; `drain(workers)` runs the list with at most `workers`
// jobs in flight, each free worker taking the earliest job left, so one worker runs them in the serial order. After a failure (a job that
// threw, or `fail(pos, error)`) only the jobs before the failed place still start: the serial run would have run them before it got there,
// so one of them may hold the failure it names. Nothing after that place starts, and drain throws the earliest failure.
// `bound` (optional) is the last place that may still start or fail the run, read at each use: a caller that has stopped the run
// lowers it, and a job or a failure after it counts no more.
function createQueue(bound = () => Infinity) {
  const pending = new Set();
  const failures = [];
  let running = 0;
  let idle = [];
  const wake = () => {
    const waiting = idle;
    idle = [];
    for (const resume of waiting) resume();
  };
  const take = () => {
    const end = failures.reduce((min, f) => Math.min(min, f.at.pos), Infinity);
    let best = null;
    for (const job of pending) if (job.pos < end && job.pos <= bound() && (best === null || job.pos < best.pos)) best = job;
    return best;
  };
  const loop = async () => {
    for (;;) {
      const job = take();
      if (job === null) {
        // A job in flight can still add work, or an earlier place to the list.
        if (running === 0) return;
        await new Promise((resume) => idle.push(resume));
        continue;
      }
      pending.delete(job);
      running++;
      try {
        await job.run();
      } catch (e) {
        failures.push({ at: job, error: e });
      }
      running--;
      wake();
    }
  };
  const real = () => failures.filter((f) => f.at.pos <= bound());
  const earliest = () => real().reduce((a, b) => (b.at.pos < a.at.pos ? b : a));
  return {
    add(pos, run) {
      const job = { pos, run };
      pending.add(job);
      wake();
      return job;
    },
    lower(job, pos) {
      if (pos < job.pos) job.pos = pos;
    },
    fail(pos, error) {
      failures.push({ at: { pos }, error });
    },
    async drain(workers) {
      await Promise.all(Array.from({ length: workers }, loop));
      if (real().length > 0) throw earliest().error;
    },
    // The place of the failure that drain threw.
    failedAt: () => (real().length > 0 ? earliest().at.pos : Infinity),
  };
}

module.exports = { VARIABLE, DEFAULT_WORKERS, MAX_WORKERS, readWorkerCount, runPool, createQueue };
