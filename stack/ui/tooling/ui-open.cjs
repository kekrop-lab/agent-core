// ui-open.cjs — what a story or screen state that does not open in time is, the second attempt and the stop of the run
// (facts UI-LAY-15 to UI-LAY-17), the same for one whose page froze (UI-LAY-18 to UI-LAY-20). The accessibility core and the screenshot compare with its renderers use it; the module holds
// no knowledge of those scripts, so a line that needs a command name is given it. Not a command: it is required.

'use strict';

const { BrowserError, EXPIRED, raceDeadline, NotOpenedError, FrozenError, freeze, silent } = require('./ui-browser.cjs');

// UI-LAY-15: fixed; no environment variable, no config key.
const NAVIGATION_TIMEOUT_MS = 30000;
// UI-LAY-18: the limit of one call to an open page, fixed likewise.
const CALL_TIMEOUT_MS = 30000;
// UI-LAY-17: fixed likewise.
const STOP_AFTER = 5;
// UI-WA-102: the limit of closing a browser context.
const CLOSE_TIMEOUT_MS = 15000;

// For the navigation and the marker wait only: the same time-out anywhere else is no failure to open. It is told apart by the kind
// of the error and by the place this wraps, never by its message.
async function reached(promise, what) {
  try {
    return await promise;
  } catch (e) {
    if (e && e.name === 'TimeoutError') throw new NotOpenedError(`${what} did not open in time`);
    throw e;
  }
}

// The navigation and the marker wait of a story page of a renderer: the error that it did not open carries the story id, and any
// other error of the opening is a BrowserError, so none leaves a Node stack trace (UI-LAY-16).
async function reachedStory(promise, storyId) {
  try {
    return await reached(promise, `the story ${storyId}`);
  } catch (e) {
    if (e instanceof NotOpenedError) e.storyId = storyId;
    if (e instanceof BrowserError) throw e;
    throw new BrowserError(`the story ${storyId} cannot be opened: ${String(e.message).split('\n')[0]}`);
  }
}

// UI-LAY-18: the navigation to a sample, which may never finish because its own script does not return: a page that is then silent
// has frozen. One that answers and only did not reach its load keeps the error of the browser library.
async function loaded(promise, page) {
  try {
    return await promise;
  } catch (e) {
    if (e && e.name === 'TimeoutError' && await silent(page)) throw freeze(page);
    throw e;
  }
}

// UI-LAY-15: closes the context of a page that hung; false when it did not close in time and is given up.
async function closeHung(context, timeoutMs = CLOSE_TIMEOUT_MS) {
  return (await raceDeadline(context.close().catch(() => {}), Date.now() + timeoutMs)) !== EXPIRED;
}

let abandoned = false;

// UI-LAY-19: closes the browser of a renderer. One that does not close within CLOSE_TIMEOUT_MS is given up, and the command that
// switched the rule on ends the process itself (endIfGivenUp) after its work.
async function closeBrowser(browser, timeoutMs = CLOSE_TIMEOUT_MS) {
  if (await closeHung(browser, timeoutMs)) return;
  abandoned = true;
  process.stderr.write(`a browser did not close within ${timeoutMs / 1000} s and is given up\n`);
}

const gaveUpABrowser = () => abandoned;

// What was given up may keep the process alive: it ends, with the exit code set by then, once what it printed is out, and the
// browsers it started end with it. Not at once: Node first reports a rejection that nothing reads. Call it last.
function endIfGivenUp() {
  if (abandoned) setImmediate(() => process.stdout.write('', () => process.stderr.write('', () => process.exit())));
}

// The `retire` of a page pool (ui-browser.cjs): true for a page that did not open, its context closed. `name` is the command,
// `storyId` the story of the call, absent for a sample.
const retireHung = (name, storyId, timeoutMs = CLOSE_TIMEOUT_MS) => async (e, context) => {
  if (!(e instanceof NotOpenedError)) return false;
  if (!(await closeHung(context, timeoutMs))) process.stderr.write(`${name}: ${storyId === undefined ? 'a sample' : `story ${storyId}`}: its browser context did not close within ${timeoutMs / 1000} s and is given up\n`);
  return true;
};

// UI-LAY-15, UI-LAY-19: runs `open` and, when the state did not open in time or its page froze, once more: two attempts in all.
// {failed: true, word} when the second did not give an answer either, `word` being its cause word, else {failed: false, value,
// second}, `second` false or the cause word of the first attempt. Every other error is passed on.
async function openTwice(open) {
  let first = false;
  for (;;) {
    try {
      return { failed: false, value: await open(), second: first };
    } catch (e) {
      if (!(e instanceof NotOpenedError)) throw e;
      if (first !== false) return { failed: true, word: e.word };
      first = e.word;
    }
  }
}

// The stop, counted by the place in the serial order, whatever order the states finished in. `add(index)` notes a state that did
// not open twice; `certain()` once no further state has to be started; `last()` is the place after which nothing counts (Infinity
// while the run is not stopped); `indexes()` are the states that stopped it, in the serial order.
function createStop() {
  const failed = [];
  const certain = () => failed.length >= STOP_AFTER;
  return {
    add(index) { failed.push(index); failed.sort((a, b) => a - b); },
    certain,
    last: () => (certain() ? failed[STOP_AFTER - 1] : Infinity),
    indexes: () => failed.slice(0, STOP_AFTER),
  };
}

// UI-LAY-15, UI-LAY-20: `word` is the cause word of the first attempt.
const secondAttemptText = (state, word) => `${state} ${word === 'frozen' ? 'answered' : 'opened'} at the second attempt`;
// UI-LAY-17, UI-LAY-20: `frozen` is whether at least one of the states of the stop froze.
const stoppedText = (states, notChecked, frozen) => `stopped after ${STOP_AFTER} states that did not open${frozen ? ' or froze' : ''}: ${states.join(', ')}; ${notChecked} not checked`;

module.exports = { NAVIGATION_TIMEOUT_MS, CALL_TIMEOUT_MS, STOP_AFTER, CLOSE_TIMEOUT_MS, NotOpenedError, FrozenError, loaded, reached, reachedStory, closeHung, closeBrowser, gaveUpABrowser, endIfGivenUp, retireHung, openTwice, createStop, secondAttemptText, stoppedText };
