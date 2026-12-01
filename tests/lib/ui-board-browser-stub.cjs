// tests/lib/ui-board-browser-stub.cjs — a stand-in for the headless browser in the tests of ui-board.cjs (facts UI-BRD-24, UI-BRD-34).
// Loaded with `node --require`, it replaces the exports of stack/ui/tooling/ui-browser.cjs that the REAL web renderer
// (stack/ui-web/tooling/ui-web-renderer.cjs) calls — launch, newContext, serveStatic, settle — by a fake browser whose page answers
// from a table. The renderer's own storyParams() therefore runs; only Chromium is missing. Node core only.
//
// The table is the JSON file named by $UI_BOARD_STUB:
//   { "launchFail": true }                     the browser cannot start (a BrowserError, as when Playwright is not installed)
//   { "stories": { "<story id>": { "ds": .., "screen": .., "state": .., "error": true, "hang": true } }, "log": "<file>" }
// A story that is not in the table shows no parameter at all. `error` is a story Storybook reports as failed to render, `hang` one that
// shows neither its content nor an error (the wait of the renderer times out), `crash` one whose page the browser loses while it is waited for, `evaluateFail` one whose parameters cannot be read. Every story page opened is appended to the log as one
// line, in the order of the opening, so a test sees which stories the board opened and that it opened each once.

'use strict';

const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..', '..');
const browser = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const table = JSON.parse(fs.readFileSync(process.env.UI_BOARD_STUB, 'utf8'));
const stories = table.stories || {};

browser.launch = async () => {
  if (table.launchFail) throw new browser.BrowserError('the browser cannot start: stub, no Chromium here');
  return {
    async newContext() { return { async newPage() { return makePage(); }, async close() {} }; },
    async close() {},
  };
};
browser.newContext = async (b) => b.newContext();
browser.serveStatic = async () => ({ url: 'http://127.0.0.1:1', close: async () => {} });
browser.settle = async () => {};

function makePage() {
  let story = null;
  const entry = () => stories[story] || {};
  return {
    async goto(url) {
      story = new URL(url).searchParams.get('id');
      if (table.log) fs.appendFileSync(table.log, `${story}\n`);
    },
    async waitForSelector() {
      if (entry().crash) throw new Error('page.waitForSelector: Target page, context or browser has been closed\nCall log: stub');
      if (entry().hang) {
        const e = new Error('page.waitForSelector: Timeout 60000ms exceeded.\nCall log: stub');
        e.name = 'TimeoutError';
        throw e;
      }
    },
    async $(selector) {
      return selector === 'body.sb-show-errordisplay' && entry().error ? {} : null;
    },
    // Runs the function the renderer sends to the page against a body that answers getAttribute from the table, under the attribute
    // names the preview template writes, so a renderer that reads another name gets null.
    async evaluate(fn) {
      const s = entry();
      if (s.evaluateFail) throw new Error('page.evaluate: Execution context was destroyed\nCall log: stub');
      const attrs = { 'data-ui-web-ds': s.ds, 'data-ui-web-screen': s.screen, 'data-ui-web-state': s.state };
      const saved = global.document;
      global.document = { body: { getAttribute: (name) => (attrs[name] === undefined ? null : attrs[name]) } };
      try { return fn(); } finally { global.document = saved; }
    },
  };
}
