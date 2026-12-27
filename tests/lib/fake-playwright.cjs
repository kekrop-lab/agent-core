// tests/lib/fake-playwright.cjs — a stand-in for the `playwright` package, installed by
// tests/lib/ui-web-shot-cases.cjs as <fixture>/node_modules/playwright/index.js (CI test images have no
// npm packages and no browser; the real Playwright and Chromium were run against the scripts by hand).
//
// It records what the layer's scripts ask of a browser, one JSON line per call, to the file named by
// FAKE_PW_LOG, and answers from the environment:
//   FAKE_PW_MODE=launch-fails   chromium.launch() rejects (a browser that cannot start)
//   FAKE_PW_PSEUDO=1            the page has window.pseudoLocale
//   FAKE_PW_DOM=<file>          JSON array of {dataDs, rect?} in document order: the tagged elements of the page; rect is
//                               {left, top, width, height} in CSS px (default 0, 0, 10, 10)
//   FAKE_PW_PAGE=<file>         JSON {width, height, scrollX?, scrollY?}: the scrollable size of the page (default 640x480)
//   FAKE_PW_PARAMS=<file>       JSON {"<storyId>": {ds, state}}: the body attributes a story page carries
// `page.evaluate` and `page.evaluateHandle` run the function the script sent against a tiny stub of the
// browser's `document`, so the in-page code (the root lookup, the waiting for fonts and images) is the code
// that runs here, not a copy of it.

'use strict';

const fs = require('fs');
const http = require('http');

function log(entry) {
  if (process.env.FAKE_PW_LOG) fs.appendFileSync(process.env.FAKE_PW_LOG, `${JSON.stringify(entry)}\n`);
}

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

function elements() {
  const list = process.env.FAKE_PW_DOM ? JSON.parse(fs.readFileSync(process.env.FAKE_PW_DOM, 'utf8')) : [];
  return list.map((e, index) => ({
    index,
    getAttribute: (name) => (name === 'data-ds' ? e.dataDs : null),
    dataDs: e.dataDs,
    // What the snapshot of the geometry rules reads (ui-web-geometry.cjs, UI-WEB-275): the stub page is flat and marks no end slot.
    parentElement: null,
    // The snapshot also asks whether an element has a box of its own and, when it has none, walks its children; the stub elements are boxed and flat.
    children: [],
    getClientRects: () => [{}],
    querySelectorAll: () => [],
    getBoundingClientRect: () => {
      const r = e.rect || { left: 0, top: 0, width: 10, height: 10 };
      return { left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height, width: r.width, height: r.height };
    },
  }));
}

function pageSize() {
  return process.env.FAKE_PW_PAGE ? JSON.parse(fs.readFileSync(process.env.FAKE_PW_PAGE, 'utf8')) : { width: 640, height: 480 };
}

// The globals of the page. They are one set for all pages and stay while any in-page function is running: the pages of a run are used at
// once, so a call that ends must not take them from a call that still awaits (two animation frames come after the fonts and images).
const PAGE_GLOBALS = ['document', 'window', 'requestAnimationFrame'];
let running = 0;
let installed = [];

// Async: an in-page function that awaits (fonts, images) keeps the stub until it settles.
async function withDocument(fn, arg) {
  const images = process.env.FAKE_PW_IMAGES ? JSON.parse(process.env.FAKE_PW_IMAGES) : [];
  const stub = {
    fonts: { ready: Promise.resolve() },
    images: images.map((complete) => ({ complete, addEventListener: (ev, cb) => { if (ev === 'load') setTimeout(cb, 5); } })),
    querySelectorAll: (sel) => (sel === '[data-ds]' ? elements() : []),
    // The stub page has no story container (so the capture's wait for content is skipped) and no Storybook preview (so its wait for the
    // completed render is skipped), like a static page that is no Storybook.
    getElementById: () => null,
    // The snapshot asks whether the page holds a `data-ds-outlet` element (UI-WEB-375): the stub page holds none.
    querySelector: () => null,
    body: { getAttribute: () => null, classList: { contains: () => false } },
    documentElement: { scrollWidth: pageSize().width, scrollHeight: pageSize().height },
  };
  if (running++ === 0) installed = PAGE_GLOBALS.filter((name) => !(name in globalThis));
  // settle() also waits two animation frames after the CSS images; the stub has no stylesheet, so a frame is a timer tick.
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  globalThis.document = stub;
  const scroll = { scrollX: pageSize().scrollX || 0, scrollY: pageSize().scrollY || 0, scrollTo: () => {} };
  globalThis.window = process.env.FAKE_PW_PSEUDO === '1' ? { ...scroll, pseudoLocale: { enable: () => log({ call: 'pseudo.enable' }) } } : scroll;
  try {
    return await fn(arg);
  } finally {
    if (--running === 0) for (const name of installed) delete globalThis[name];
  }
}

class Page {
  constructor(viewport) { this.url = null; this.size = viewport || null; }
  // The window: what the context was opened with, then what setViewportSize last set (logged, so a test sees the order against the shots).
  viewportSize() { return this.size === null ? null : { ...this.size }; }
  async setViewportSize(size) { this.size = { ...size }; log({ call: 'setViewportSize', size }); }
  async goto(url) {
    this.url = url;
    log({ call: 'goto', url });
    if (/^http:\/\/127\.0\.0\.1:/.test(url)) {
      // The story page is served by the layer's own static server: fetch it, as a browser would.
      const status = await new Promise((resolve) => http.get(url.replace(/\?.*$/, ''), (res) => { res.resume(); resolve(res.statusCode); }));
      log({ call: 'served', status });
    }
  }
  async addStyleTag(opts) { log({ call: 'addStyleTag', content: opts.content }); }
  async evaluate(fn, arg) {
    log({ call: 'evaluate' });
    if (/body\.getAttribute/.test(String(fn))) {
      const params = process.env.FAKE_PW_PARAMS ? JSON.parse(fs.readFileSync(process.env.FAKE_PW_PARAMS, 'utf8')) : {};
      const id = decodeURIComponent(/id=([^&]*)/.exec(this.url)[1]);
      const p = params[id] || {};
      return { ds: p.ds === undefined ? null : p.ds, state: p.state === undefined ? null : p.state };
    }
    // A look of the quiet-DOM wait (its observer of mutations): the stub page never mutates and is never replaced.
    if (/MutationObserver/.test(String(fn))) return { fresh: false, mutations: 0, longTasks: 0 };
    return withDocument(fn, arg);
  }
  async evaluateHandle(fn, arg) {
    log({ call: 'evaluateHandle', arg });
    const found = await withDocument(fn, arg);
    return { asElement: () => (found ? {
      screenshot: async (opts) => { log({ call: 'element.screenshot', opts, dataDs: found.dataDs }); return PNG; },
      evaluate: (fn, arg) => withDocument((a) => fn(found, a), arg),
    } : null) };
  }
  // The waits of a capture after the story is shown: the predicate runs against the stub, so the render-phase wait sees a page with no
  // preview.
  async waitForFunction(fn, arg, opts) {
    log({ call: 'waitForFunction', opts });
    const value = await withDocument(fn, arg);
    return { jsonValue: async () => value };
  }
  async waitForSelector(sel, opts) { log({ call: 'waitForSelector', sel, opts }); }
  async $(sel) { log({ call: '$', sel }); return process.env.FAKE_PW_STORY_ERROR === '1' ? {} : null; }
  async screenshot(opts) { log({ call: 'page.screenshot', opts }); return PNG; }
}

class Context {
  constructor(opts) { this.opts = opts; log({ call: 'newContext', opts }); }
  async route(pattern, handler) {
    log({ call: 'route', pattern });
    const verdicts = {};
    for (const url of ['file:///x.html', 'http://127.0.0.1:1/x', 'data:text/plain,x', 'blob:x', 'https://example.com/font.woff2', 'http://example.com/x', 'http://127.0.0.10/x']) {
      let result = null;
      handler({ request: () => ({ url: () => url }), continue: () => { result = 'continue'; }, abort: () => { result = 'abort'; } });
      verdicts[url] = result;
    }
    log({ call: 'route.verdicts', verdicts });
  }
  async newPage() { return new Page(this.opts && this.opts.viewport); }
}

module.exports = {
  chromium: {
    async launch(opts) {
      log({ call: 'launch', opts });
      if (process.env.FAKE_PW_MODE === 'launch-fails') throw new Error("Executable doesn't exist at /fake/chromium\nrun npx playwright install");
      return { async newContext(o) { return new Context(o); }, async close() { log({ call: 'browser.close' }); } };
    },
  },
};
