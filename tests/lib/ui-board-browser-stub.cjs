// tests/lib/ui-board-browser-stub.cjs — a stand-in for the headless browser in the tests of ui-board.cjs (facts UI-BRD-24, UI-BRD-34).
// Loaded with `node --require`, it replaces the exports of stack/ui/tooling/ui-browser.cjs that the REAL web renderer
// (stack/ui-web/tooling/ui-web-renderer.cjs) calls — launch, newContext, serveStatic, settle — by a fake browser whose page answers
// from a table. The renderer's own storyParams() therefore runs; only Chromium is missing. Node core only.
//
// The table is the JSON file named by $UI_BOARD_STUB:
//   { "launchFail": true }                     the browser cannot start (a BrowserError, as when Playwright is not installed)
//   { "stories": { "<story id>": { "ds": .., "screen": .., "state": .., "error": true, "hang": true } }, "log": "<file>", "settleLog": "<file>" }
// A story that is not in the table shows no parameter at all. `error` is a story Storybook reports as failed to render, `hang` one that
// shows neither its content nor an error (the wait of the renderer times out), `empty` one that shows the render marker but no content in its story container (the same timeout), `crash` one whose page the browser loses while it is waited for, `evaluateFail` one whose parameters cannot be read, `delay` the milliseconds the page takes to show the story (different delays make the stories finish out of order). Every story page opened is appended to the log as one
// line, in the order of the opening, so a test sees which stories the board opened and that it opened each once.

'use strict';

const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..', '..');
// $UI_BOARD_STUB_LAYERS (a directory that holds `stack/ui` and `stack/ui-web`, as a project's `.claude/` does) stands in for the layers of this
// repository: the board of a copy of them loads the browser module of the copy, and that is the module to replace.
const browser = require(path.join(process.env.UI_BOARD_STUB_LAYERS || REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const table = JSON.parse(fs.readFileSync(process.env.UI_BOARD_STUB, 'utf8'));
const stories = table.stories || {};
let created = 0;
let live = 0;
let maxLive = 0;

browser.launch = async () => {
  if (table.launchFail) throw new browser.BrowserError('the browser cannot start: stub, no Chromium here');
  return {
    async newContext() { return { async newPage() { created++; return makePage(); }, async close() {} }; },
    // UI-LAY-10: the pages made and the most stories open at once, one line when the browser closes (`pagesLog`).
    async close() { if (table.pagesLog) fs.appendFileSync(table.pagesLog, `pages ${created} live ${maxLive}\n`); },
  };
};
browser.newContext = async (b) => b.newContext();
browser.serveStatic = async () => ({ url: 'http://127.0.0.1:1', close: async () => {} });
// A settle (fonts, images, DOM quiet) is appended to the settle log, so a test sees that the lookup of the board never waits for one.
browser.settle = async () => { if (table.settleLog) fs.appendFileSync(table.settleLog, 'settle\n'); };

function makePage() {
  let story = null;
  let open = false;
  const entry = () => stories[story] || {};
  // A story is open from its navigation to the end of its read, or to the failure that ends it.
  const end = () => { if (open) { open = false; live--; } };
  return {
    async goto(url) {
      story = new URL(url).searchParams.get('id');
      open = true;
      live++;
      maxLive = Math.max(maxLive, live);
      if (table.log) fs.appendFileSync(table.log, `${story}\n`);
    },
    async waitForSelector() {
      if (entry().delay) await new Promise((resolve) => setTimeout(resolve, entry().delay));
      if (entry().crash) end();
      if (entry().crash) throw new Error('page.waitForSelector: Target page, context or browser has been closed\nCall log: stub');
      if (entry().hang) {
        end();
        const e = new Error('page.waitForSelector: Timeout 60000ms exceeded.\nCall log: stub');
        e.name = 'TimeoutError';
        throw e;
      }
    },
    // The wait of the renderer for content in the story container (UI-BRD-48): a story with `empty` has the render marker and never any content.
    async waitForFunction() {
      if (entry().empty) {
        end();
        const e = new Error('page.waitForFunction: Timeout 60000ms exceeded.\nCall log: stub');
        e.name = 'TimeoutError';
        throw e;
      }
    },
    async $(selector) {
      if (selector === 'body.sb-show-errordisplay' && entry().error) { end(); return {}; }
      return null;
    },
    // Runs the function the renderer sends to the page against a body that answers getAttribute from the table, under the attribute
    // names the preview template writes, so a renderer that reads another name gets null.
    async evaluate(fn) {
      const s = entry();
      if (s.evaluateFail) { end(); throw new Error('page.evaluate: Execution context was destroyed\nCall log: stub'); }
      const attrs = { 'data-ui-web-ds': s.ds, 'data-ui-web-screen': s.screen, 'data-ui-web-state': s.state };
      const saved = global.document;
      global.document = { body: { getAttribute: (name) => (attrs[name] === undefined ? null : attrs[name]) } };
      try { return fn(); } finally { global.document = saved; end(); }
    },
  };
}
