// tests/lib/ui-web-a11y-store-requests-browser-cases.cjs — the cases of tests/ui-web-a11y-store-requests-browser.test.sh (facts UI-WA-100,
// UI-WA-102): what the watch of the kept accessibility results says of real pages in the real browser, one screen for each near miss, asked
// of the driver of the gate with no job around it; and what the driver says of a story. CI-only, as the other browser cases.

'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { check, tmp, put } = require('./ui-assert.cjs');
const { WEB, storybook, browserCases } = require('./ui-a11y-browser-harness.cjs');

const { fx } = WEB;
const TEXTS = '{"save":"Save"}\n';

async function test(label, fn) {
  try { await fn(); check(label, true); } catch (e) { check(label, false, String(e.stack).split('\n').slice(0, 12).join('\n')); }
}

const page = (script, head = '') => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>p</title>${head}</head><body><main><h1>Page</h1><p><button type="button">Save</button></p></main>\n<script>${script}</script></body></html>\n`;
const get = (url, more = '') => `fetch('${url}'${more}).then((r) => r.text()).catch(() => {});`;
const preload = (url) => `<link rel="preload" as="fetch" href="${url}" crossorigin>`;

// `setup` is a screen that does not wait for the network to rest, as one with a setup script.
function screens(other) {
  return {
    kept: {
      clean: { html: page('') },
      own: { html: page(`${get('/texts/en.json')} const x = new XMLHttpRequest(); x.open('GET', '/texts/en.json'); x.send();`) },
      'own-preload': { html: page(`addEventListener('load', () => { ${get('/texts/en.json')} });`, preload('/texts/en.json')) },
    },
    // Each with the start of why it is not kept.
    refused: {
      // The preload is the only request: the fetch it serves makes none of its own.
      preload: { why: 'it asked for data: GET', html: page(`addEventListener('load', () => { ${get('/api/data')} });`, preload('/api/data')) },
      prefetch: { why: 'it asked for data: GET', html: page('', '<link rel="prefetch" href="/api/data">') },
      'other-script': { why: 'it asked another origin: GET', html: page('', `<script src="${other}/config.js"></script>`) },
      'other-origin': { why: 'it asked another origin: GET', html: page(get(`${other}/texts/en.json`)) },
      'other-method': { why: 'it asked for data: POST', html: page(get('/texts/en.json', ", { method: 'POST' }")) },
      'not-modified': { why: 'it asked for data: GET', html: page(get('/revalidate', ", { headers: { 'If-None-Match': '\"v\"' } }")) },
      redirect: { why: 'it asked for data: GET', html: page(get('/moved')) },
      'one-byte': { why: 'it asked for data: GET', html: page(get('/altered')) },
      'not-in-key': { why: 'it asked for data: GET', html: page(get('/elsewhere')) },
      beacon: { why: 'it asked for data: POST', html: page("navigator.sendBeacon('/api/data', 'x');") },
      imports: { why: 'it asked for data: GET', setup: true, html: page("new Worker('/worker.js');") },
      worker: { why: 'it has a service worker', html: page("navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(() => new Promise((r) => setTimeout(r, 300)));") },
      shared: { why: '', setup: true, html: page("new SharedWorker('/shared.js').port.start();") },
      socket: { why: 'it opened a WebSocket to ws:', html: page("new WebSocket('ws://' + location.host + '/live');") },
      // Whether the page closed it before its end was seen is a matter of timing, so either reason may be the first.
      stream: { why: /^(?:it asked for data: GET \S+\/events|the request GET \S+\/events was aborted or failed)$/, html: page("const s = new EventSource('/events'); s.onmessage = () => s.close(); s.onerror = () => s.close();") },
      // UI-WA-102: an image that is never answered, beside a setup that does not wait for it.
      'late-image': { why: 'an image did not load in time', setup: true, html: page("addEventListener('load', () => setTimeout(() => { const i = new Image(); i.src = '/never.png'; i.alt = ''; document.body.appendChild(i); }, 0));") },
    },
  };
}

async function serve(pages) {
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    const send = (status, body, type, more) => { res.writeHead(status, { 'Content-Type': type || 'text/plain', 'Access-Control-Allow-Origin': '*', ...more }); res.end(body); };
    if (url === '/texts/en.json') return send(200, TEXTS, 'application/json');
    if (url === '/api/data') return send(200, '{"save":"From a backend"}', 'application/json');
    if (url === '/config.js') return send(200, 'window.config = 1;', 'text/javascript');
    if (url === '/revalidate') return req.headers['if-none-match'] ? send(304, '') : send(200, TEXTS);
    if (url === '/moved') return send(302, '', 'text/plain', { Location: '/texts/en.json' });
    if (url === '/altered') return send(200, `${TEXTS} `);
    if (url === '/elsewhere') return send(200, 'another file of the tree');
    if (url === '/worker.js') return send(200, "importScripts('/config.js');", 'text/javascript');
    if (url === '/sw.js') return send(200, 'self.addEventListener("fetch", () => {});', 'text/javascript');
    if (url === '/shared.js') return send(200, '', 'text/javascript');
    if (url === '/events') return send(200, 'data: 1\n\n', 'text/event-stream');
    if (url === '/never.png') return;
    const html = pages[url.slice(1).replace(/\.html$/, '')];
    return html === undefined ? send(404, '') : send(200, html.html, 'text/html');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((done) => { server.close(() => done()); server.closeAllConnections(); }) };
}

async function cases() {
  const core = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-a11y-core.cjs'));
  const browserLib = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
  const cache = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-a11y-cache.cjs'));

  const elsewhere = await serve({});
  const { kept, refused } = screens(elsewhere.url);
  const all = { ...kept, ...refused };
  const server = await serve({ ...all, nameless: { html: page('').replace('>Save</button>', '></button>') } });
  const hashes = new Set([crypto.createHash('sha256').update(TEXTS).digest('hex')]);
  const sb = tmp('ui-web-a11y-requests');
  put(sb, 'iframe.html', storybook(WEB, { 'btn--default': { ds: 'DS-BTN', state: 'default', html: '<div data-ds="DS-BTN@1"><button type="button">Go</button></div>' } }));
  const profile = { name: 'ui-web-a11y', rootAttr: 'data-ds', storyAttrs: { ds: 'data-ui-web-ds', state: 'data-ui-web-state' } };
  const driver = await core.createDriver(profile, {
    viewport: { width: 640, height: 480 }, storybookDir: sb, appOrigin: server.url, workers: 1,
    keeping: { story: cache.watchStory, screen: (context) => cache.watchScreen(context, { origin: server.url, hashes }) },
  });
  try {
    const scan = async (id) => driver.checkScreen(server.url, { id, screen: id, state: null, path: `/${id}.html`, steps: [], setup: all[id].setup ? 'return 1;' : null });
    // Four at a time, as the job does.
    const ids = Object.keys(all);
    const results = {};
    let next = 0;
    await Promise.all([0, 1, 2, 3].map(async () => { while (next < ids.length) { const id = ids[next++]; results[id] = await scan(id); } }));
    for (const id of Object.keys(kept)) {
      await test(`UI-WA-100 kept: ${id}`, async () => assert.deepStrictEqual([results[id].failed, results[id].unkept], [undefined, null]));
    }
    for (const [id, { why }] of Object.entries(refused)) {
      await test(`UI-WA-100 UI-WA-102 not kept: ${id}`, async () => {
        assert.strictEqual(results[id].failed, undefined);
        const said = results[id].unkept;
        assert.ok(typeof said === 'string' && (typeof why === 'string' ? said.startsWith(why) : why.test(said)), String(said));
      });
    }

    // UI-WA-102: the settle that follows the wait for a root is that of the state too.
    const story = async () => {
      await driver.openStory('btn--default');
      await driver.checkStory('DS-BTN');
      return driver.storyUnkept();
    };
    await test('UI-WA-102 a story is kept when nothing ran out', async () => assert.strictEqual(await story(), null));
    await test('UI-WA-102 a story whose late root waits for an image in vain is not kept', async () => {
      const wait = browserLib.waitForRoot;
      browserLib.waitForRoot = (pg, id, attribute, options) => { options.onLapse(); return wait(pg, id, attribute, options); };
      try {
        assert.strictEqual(await story(), 'an image did not load in time');
      } finally {
        browserLib.waitForRoot = wait;
      }
    });

    // UI-WA-102: a context that never closes, with the real browser behind it: the result that was read is still returned, it is not kept,
    // and the next state is scanned.
    await test('UI-WA-102 a context that does not close leaves its finding, is not kept and does not hold the next state', async () => {
      const open = browserLib.newContext;
      let stick = false;
      browserLib.newContext = async (...args) => {
        const context = await open(...args);
        if (stick) context.close = () => new Promise(() => {});
        stick = false;
        return context;
      };
      const bound = await core.createDriver(profile, {
        viewport: { width: 640, height: 480 }, storybookDir: sb, appOrigin: server.url, closeTimeoutMs: 2000,
        keeping: { story: async () => null, screen: (context) => cache.watchScreen(context, { origin: server.url, hashes }) },
      });
      const state = (id) => bound.checkScreen(server.url, { id, screen: id, state: null, path: `/${id}.html`, steps: [], setup: null });
      try {
        // The next context is that of the screen.
        stick = true;
        const one = await state('nameless');
        assert.strictEqual(one.unkept, 'its browser context did not close in time');
        assert.deepStrictEqual(one.violations.map((v) => v.rule), ['button-name']);
        const two = await state('clean');
        assert.deepStrictEqual([two.failed, two.unkept, two.violations.length], [undefined, null, 0]);
      } finally {
        browserLib.newContext = open;
        await bound.close();
      }
    });
  } finally {
    await driver.close();
    await server.close();
    await elsewhere.close();
  }
}

browserCases(WEB, cases, 'what stops a screen or a story from being kept, read from real pages in the real browser');
