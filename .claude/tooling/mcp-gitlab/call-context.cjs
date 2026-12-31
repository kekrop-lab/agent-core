// VENDORED from agent-core@v2.70.0 — do not edit here; open a task in agent-core
/*
 * call-context.cjs — what one "tools/call" carries through its handler (Task #1457): the abort signal
 * (MCP-VAL-11), the start time of the call budget (MCP-MR-58), progress notifications (MCP-VAL-10), and the gate
 * the GitLab client asks before every request (MCP-MR-57). server.cjs creates one per call and hands it to every
 * handler as the second argument. This module owns no transport: progress frames go out through the `send` the
 * server gives it.
 */

'use strict';

// A heartbeat while a call waits: below the 15 s MCP-MR-56 allows between two reports. Mutable for tests only.
const HEARTBEAT = { intervalMs: 10000 };

/** A request that must not be sent: the call was aborted, or is past its budget. `rule` is the refusal rule. */
class CallStoppedError extends Error {
  constructor(rule, message) {
    super(message);
    this.name = 'CallStoppedError';
    this.rule = rule;
  }
}

function abortedError() {
  return new CallStoppedError('aborted', 'the call was cancelled, so no further request is sent');
}

/**
 * `progressToken` undefined: the request carried none and nothing is ever sent. Nothing is sent after `finish()`
 * (the response is written) or an abort either.
 */
function createCall({ progressToken, send } = {}) {
  const controller = new AbortController();
  let sequence = 0;
  let finished = false;
  return {
    signal: controller.signal,
    startedAt: Date.now(),
    cancelReason: undefined,
    progress(message) {
      if (progressToken === undefined || finished || controller.signal.aborted) return;
      sequence += 1;
      send({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken, progress: sequence, message } });
    },
    abort(reason) {
      if (controller.signal.aborted) return;
      this.cancelReason = reason;
      controller.abort();
    },
    finish() {
      finished = true;
    },
  };
}

/** Repeats `message()` as progress until the returned function is called. */
function heartbeat(call, message) {
  const timer = setInterval(() => call.progress(message()), HEARTBEAT.intervalMs);
  return () => clearInterval(timer);
}

/** A timer that an abort of `signal` ends at once, with CallStoppedError. */
function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(abortedError());
      return;
    }
    let timer = null;
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortedError());
    };
    timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * The one place a request of a call is allowed or refused: gitlab.cjs asks `beforeRequest(changes)` directly before
 * each request it sends, so a request added later cannot skip it. An aborted call sends nothing; with a `budgetMs`, a
 * call that old sends nothing that changes anything. `stopped` keeps the refusal, because the code between a request
 * and the tool's result may word the failure as GitLab's.
 */
function createGate(call, { budgetMs } = {}) {
  const gate = {
    stopped: null,
    beforeRequest(changes) {
      let stop = null;
      if (call.signal.aborted) {
        stop = abortedError();
      } else if (changes && budgetMs !== undefined && Date.now() - call.startedAt >= budgetMs) {
        stop = new CallStoppedError(
          'call-budget',
          `this call is older than its budget of ${budgetMs / 1000} s, after which the caller may have given up: ` +
            'nothing was merged. Call mr_merge again.',
        );
      }
      if (stop === null) return;
      gate.stopped = stop;
      throw stop;
    },
  };
  return gate;
}

module.exports = { HEARTBEAT, CallStoppedError, createCall, createGate, heartbeat, sleep };
