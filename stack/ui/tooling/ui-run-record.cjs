#!/usr/bin/env node
// ui-run-record.cjs — what a scan or a compare that is ended from outside, or loses its browser, has done: the run record and the one line
// that says it (facts UI-WA-116 to UI-WA-118, UI-WEB-700, UI-WEB-701, UI-RNA-61, UI-RN-80). The accessibility core and the screenshot
// compare write it; the job script reads it back through `report`, and the stores are rebuilt from `read`. Node core only.
//
// Owns: the variables UI_RUN_RECORD (the file, set by the job script alone) and UI_RUN_ID (which run the file is of), the format of the
// record and the text of the line. Deliberately NOT here: what may be kept (the keeper of each job) and the store itself
// (ui-web-shot-store.cjs).
//
// The record is one JSON object per line, each written whole by one append: {format, id, name} first, {total} once the states are counted,
// {b, n, i} when a state (a render) begins and {d, c, ...} when it is done, {c} when the count of done states moves by itself, {store} once
// by the one who publishes. A last line with no newline was not written whole and is dropped; any other line that cannot be read makes the
// whole record unread: every doubt drops.
//
//   node ui-run-record.cjs report --record <file> --id <id> --name <name> --status <n>
//       prints on standard error the line of a run that ended with the status <n> (above 128); exit 0

'use strict';

const fs = require('fs');
const os = require('os');
const { AsyncLocalStorage } = require('async_hooks');

const VARIABLE = 'UI_RUN_RECORD';
const ID_VARIABLE = 'UI_RUN_ID';
const FORMAT = 'ui-run-record/1';

const bucket = new AsyncLocalStorage();

// `name` is the command of the line. Without the variable the run keeps its counts in memory alone (the line of a lost browser needs them).
function createRun(name, env = process.env) {
  let file = env[VARIABLE] || null;
  let total = null;
  let done = 0;
  const open = new Map();
  let salvage = null;
  const write = (object) => {
    if (file === null) return;
    try { fs.appendFileSync(file, `${JSON.stringify(object)}\n`); } catch (_) { file = null; }
  };
  write({ format: FORMAT, id: env[ID_VARIABLE] || null, name });
  return {
    recording: () => file !== null,
    total(n) { total = n; write({ total: n }); },
    // `key` tells one begin from another; `more` is what the rebuild of a store needs, the serial index `i` for one.
    begin(key, text, more = {}) { open.set(key, text); write({ b: key, n: text, ...more }); },
    // `states` is the count of the states done, this one counted; absent when the end of a render finishes no state by itself.
    end(key, more = {}, states = undefined) {
      open.delete(key);
      if (states !== undefined) done = states;
      write({ d: key, ...more, c: done });
    },
    states(n) { if (n !== done) { done = n; write({ c: n }); } },
    store(value) { write({ store: value }); },
    // For a run given up because a call never settled after the browser was lost: `publish` calls what was last handed to `onAbandon`,
    // which publishes the store of the finished states, so nothing of that waits for the call.
    onAbandon(then) { salvage = then; },
    publish() {
      if (salvage !== null) salvage();
    },
    // Runs `fn` and returns what was handed to `keep` inside it, the calls it awaits included.
    async collect(fn) {
      const kept = [];
      const value = await bucket.run(kept, fn);
      return { value, kept };
    },
    line: (how) => lineOf(name, how, { total, done, open: [...new Set(open.values())] }),
  };
}

// For the writer of a store, inside `collect`; outside it nothing is held.
function keep(entry) {
  const kept = bucket.getStore();
  if (kept !== undefined && entry !== null) kept.push(entry);
}

function lineOf(name, how, { total, done, open }) {
  const head = `${name}: the run was ended from outside or ran out of memory (${how})`;
  return total === null ? `${head}: the states were not counted yet` : `${head}: ${done} of ${total} states done; open: ${open.length === 0 ? 'none' : open.join(', ')}`;
}

const LOST = 'the browser was lost, status 1';

// {head, lines} of a record of the run `id` and the command `name`, or null when there is none to read.
function read(file, id, name) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return null; }
  const whole = text.slice(0, text.lastIndexOf('\n') + 1).split('\n').filter((l) => l !== '');
  let lines;
  try { lines = whole.map((l) => JSON.parse(l)); } catch (_) { return null; }
  const [head, ...rest] = lines;
  if (!head || head.format !== FORMAT || head.id !== id || head.name !== name || rest.some((l) => l === null || typeof l !== 'object')) return null;
  return { head, lines: rest };
}

function countsOf(record) {
  let total = null;
  let done = 0;
  const open = new Map();
  for (const l of record === null ? [] : record.lines) {
    if (typeof l.total === 'number') total = l.total;
    if (typeof l.c === 'number') done = l.c;
    if (l.b !== undefined) open.set(l.b, l.n);
    if (l.d !== undefined) open.delete(l.d);
  }
  return { total, done, open: [...new Set(open.values())] };
}

function signalName(number) {
  const found = Object.entries(os.constants.signals).find(([, n]) => n === number);
  return found === undefined ? String(number) : found[0].replace(/^SIG/, '');
}

function reportLine(file, id, name, status) {
  return lineOf(name, `signal ${signalName(status - 128)}, status ${status}`, countsOf(read(file, id, name)));
}

module.exports = { VARIABLE, ID_VARIABLE, FORMAT, LOST, createRun, keep, read, countsOf, reportLine };

if (require.main === module) {
  const [command, ...rest] = process.argv.slice(2);
  const o = {};
  for (let i = 0; i + 1 < rest.length; i += 2) o[rest[i].replace(/^--/, '')] = rest[i + 1];
  if (command !== 'report' || !o.record || !o.name || !/^\d+$/.test(o.status || '')) {
    process.stderr.write('usage: ui-run-record.cjs report --record <file> --id <id> --name <name> --status <n>\n');
    process.exitCode = 2;
  } else {
    process.stderr.write(`${reportLine(o.record, o.id || null, o.name, Number(o.status))}\n`);
  }
}
