// ui-browser.cjs — the one place that drives the headless browser, shared by the platform layers that
// screenshot in a browser (stack/ui-web: facts UI-WEB-20, UI-WEB-21, UI-WEB-27, UI-WEB-28; stack/ui-react-native:
// UI-RN-19). Playwright and its Chromium build are a dependency of the layer, installed with the versions of
// the table in its README; this module loads them when a browser is needed and nowhere else, so every other
// script runs on Node core only. Not a command: it is required.

'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { pathToFileURL } = require('url');

class BrowserError extends Error {}

const INSTALL_HINT = 'install it as the README of the layer describes: npm install --save-dev playwright@<version of the table>, then npx playwright install chromium';

// Animations and transitions off and the caret transparent, injected into every page; the screenshot
// options repeat it for the engine's own animations.
const DETERMINISM_CSS = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.ico': 'image/x-icon',
  '.map': 'application/json', '.txt': 'text/plain; charset=utf-8',
};

function loadPlaywright() {
  const attempts = [() => require('playwright'), () => require(require.resolve('playwright', { paths: [process.cwd()] }))];
  let last = null;
  for (const attempt of attempts) {
    try { return attempt(); } catch (e) { last = e; }
  }
  throw new BrowserError(`the browser cannot start: Playwright is not installed (${last.code || last.message}); ${INSTALL_HINT}`);
}

async function launch() {
  const playwright = loadPlaywright();
  try {
    return await playwright.chromium.launch({ headless: true });
  } catch (e) {
    throw new BrowserError(`the browser cannot start: ${String(e.message).split('\n')[0]}; ${INSTALL_HINT}`);
  }
}

// A browser context at the viewport, device scale factor 1, with every request but file://, the local
// server, data: and blob: refused: a page that reaches for the network would render differently on a
// machine that has none.
// options (optional, the default is unchanged): allowOrigin, one more origin (scheme, host and port, e.g. the application
// under test) whose requests are allowed; onBlocked(url), called with the URL of each request that is aborted.
async function newContext(browser, viewport, options) {
  const o = options || {};
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  await context.route('**/*', (route) => {
    const url = route.request().url();
    let origin = null;
    if (o.allowOrigin) {
      try { origin = new URL(url).origin; } catch (_) { /* not a URL: blocked below */ }
    }
    if (/^(?:file:|data:|blob:|about:|http:\/\/127\.0\.0\.1[:/])/.test(url) || (origin !== null && origin === o.allowOrigin)) {
      route.continue();
    } else {
      if (o.onBlocked) o.onBlocked(url);
      route.abort();
    }
  });
  return context;
}

// Fonts and images are loaded, and the determinism CSS is in place, before anything is measured.
// The pseudo-locale toggle (UI-PSL-3) is a fixed-position button in a corner of the viewport; in a comparison
// image it would land on different pixels of a sample and of a story, so `compare` hides it (UI-WEB-28). The
// Designer's own render keeps it. The element carries data-pseudo-skip, the attribute of ui-pseudo-locale.js.
const HIDE_TOGGLE_CSS = '[data-pseudo-skip]{display:none!important}';

// options.hideToggle: hide the pseudo-locale toggle (the screenshot comparison does).
async function settle(page, options) {
  const hide = options && options.hideToggle ? HIDE_TOGGLE_CSS : '';
  await page.addStyleTag({ content: DETERMINISM_CSS + hide });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images).map((img) => (img.complete ? null : new Promise((resolve) => {
      img.addEventListener('load', resolve);
      img.addEventListener('error', resolve);
    }))));
  });
}

// The first element in document order whose `attribute` value is <id> or <id>@<version>, or null. The
// attribute is the web layer's data-ds (UI-MCK-5, the default) or the data-testid that react-native-web
// writes for a testID (UI-RN-19).
async function findRoot(page, id, attribute) {
  const handle = await page.evaluateHandle(({ wanted, attr }) => {
    const all = Array.from(document.querySelectorAll(`[${attr}]`));
    return all.find((el) => {
      const value = el.getAttribute(attr).trim();
      return value === wanted || value.startsWith(`${wanted}@`);
    }) || null;
  }, { wanted: id, attr: attribute || 'data-ds' });
  return handle.asElement();
}

async function shootRoot(page, id, attribute) {
  const root = await findRoot(page, id, attribute);
  if (root === null) return null;
  return root.screenshot({ animations: 'disabled', caret: 'hide', type: 'png' });
}

// A static file server on a local port for a built Storybook; a story page cannot load its modules from
// file://. Returns {url, close}.
function serveStatic(dir) {
  const base = path.resolve(dir);
  const server = http.createServer((req, res) => {
    const target = path.join(base, decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname));
    // The request path never leaves the served directory.
    if (target !== base && !target.startsWith(base + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(target, (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({
      url: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((done) => server.close(() => done())),
    }));
  });
}

module.exports = { BrowserError, launch, newContext, settle, findRoot, shootRoot, serveStatic };
