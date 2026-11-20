// tests/lib/ui-determinism-browser-cases.cjs — the cases of tests/ui-determinism-browser.test.sh (facts UI-WEB-90, UI-WEB-91): a REAL
// Chromium loads stack/ui/tooling/ui-determinism.js in the head of a page. Under automation (navigator.webdriver true, what
// Playwright's Chromium reports) an animated element and a transitioned element have no running animation at first paint; with
// navigator.webdriver overridden to false by an init script both run. CI-only like the other real-browser tests: without Playwright
// and a browser it prints SKIP and exits 0, unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by the CI job tests-playwright).

'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { check, eq, finish } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const browserLib = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const MODULE_SRC = fs.readFileSync(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-determinism.js'), 'utf8');

// The inline script at the end of the body runs before the first paint: it records what the page has by then. The transition is
// started by changing the width after a forced style flush, so a transition the rules did not remove is running at once.
const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<script src="/ui-determinism.js"></script>
<style>
@keyframes spin{from{opacity:1}to{opacity:.2}}
#anim{width:40px;height:40px;background:#f00;animation:spin 30s linear infinite}
#trans{width:40px;height:40px;background:#00f;transition:width 30s linear}
</style></head><body><div id="anim"></div><div id="trans"></div>
<script>
  var t = document.getElementById('trans');
  getComputedStyle(t).width;
  t.style.width = '200px';
  var a = document.getElementById('anim');
  window.__first = {
    animationName: getComputedStyle(a).animationName,
    transitionProperty: getComputedStyle(t).transitionProperty,
    running: document.getAnimations().length,
    marked: document.querySelectorAll('style[data-ui-determinism]').length,
  };
</script></body></html>`;

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

function server() {
  const s = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://127.0.0.1').pathname;
    if (name === '/page') res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGE);
    else if (name === '/ui-determinism.js') res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(MODULE_SRC);
    else res.writeHead(404).end();
  });
  return new Promise((resolve) => s.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${s.address().port}`, close: () => new Promise((d) => s.close(d)) })));
}

// The state of the page at first paint; override: an init script runs before the page's own scripts and reports no automation.
async function first(browser, base, override) {
  const context = await browser.newContext({ viewport: { width: 200, height: 100 } });
  try {
    if (override) await context.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true }); });
    const page = await context.newPage();
    await page.goto(`${base.url}/page`, { waitUntil: 'domcontentloaded' });
    return await page.evaluate(() => ({ webdriver: navigator.webdriver, first: window.__first }));
  } finally {
    await context.close();
  }
}

async function main() {
  const playwright = available('playwright');
  let browser = null;
  if (playwright !== null) {
    try { browser = await browserLib.launch(); } catch (_) { /* no browser */ }
  }
  if (browser === null) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-WEB-90 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-determinism browser cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    return;
  }
  const base = await server();
  try {
    const auto = await first(browser, base, false);
    eq('UI-WEB-91 the automated browser reports navigator.webdriver true', true, auto.webdriver);
    eq('UI-WEB-90 under automation the animated element has animation-name none at first paint', 'none', auto.first.animationName);
    eq('UI-WEB-90 under automation the transitioned element has transition-property none at first paint', 'none', auto.first.transitionProperty);
    eq('UI-WEB-90 under automation no animation or transition is running at first paint', 0, auto.first.running);
    eq('UI-WEB-90 the module inserted its style element before the body was parsed', 1, auto.first.marked);

    const human = await first(browser, base, true);
    eq('UI-WEB-91 the override makes navigator.webdriver false', false, human.webdriver);
    eq('UI-WEB-91 with navigator.webdriver false the module inserts no style element', 0, human.first.marked);
    eq('UI-WEB-91 with navigator.webdriver false the animation runs', 'spin', human.first.animationName);
    check('UI-WEB-91 with navigator.webdriver false the animation and the transition are running', human.first.running >= 2, `running: ${human.first.running}`);
  } finally {
    await browser.close();
    await base.close();
  }
}

main().then(() => finish('under automation the page that loads ui-determinism.js has no running animation or transition at first paint, and with navigator.webdriver false the animation and the transition run, in a real browser'))
  .catch((e) => { process.stderr.write(`FAIL [UI-WEB-90 determinism browser cases]: ${e && e.stack || e}\n`); process.exit(1); });
