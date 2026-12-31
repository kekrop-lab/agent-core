// tests/lib/ui-board-offset-restore-cases.cjs — the cases of tests/ui-board-offset-restore.test.sh (fact UI-BRD-32): the tree of the board
// keeps its scroll offset even when the page script restores it before the layout lets the tree scroll that far.
// The board carries its stylesheet inline, so the race is made here: a page route changes the page the browser gets and the server
// answers a stylesheet late. That stylesheet sits in a non-blocking link (media "not all", switched on by its own load), which still
// holds back the load event, so the end-of-body script runs well before the layout is final. Three scenes, each in a context of its own:
//   - full clamp: the whole stylesheet is late, the tree cannot scroll at all when the script runs, the browser clamps the offset to 0
//     (the deterministic form of the failure `expected 120, got 0`); once the stylesheet is in, the tree must stand at the kept offset
//   - partial clamp: the tree can scroll only part of the way, so the clamp is a real scroll event with a value below the kept offset;
//     that value must not replace the kept offset in storage, and the tree lands at the kept offset after load
//   - user scroll: the user scrolls the tree before load; the restore on load must not move it again
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright has them). Without them it prints a SKIP line and exits 0,
// unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.

'use strict';

const path = require('path');
const { eq, check, tmp, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-board-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const BOARD = path.join(stackDir(), 'ui', 'tooling', 'ui-board.cjs');
const browserLib = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));

const KEY = 'ui-board-tree-scroll';
const KEPT = 120;
const PARTIAL = 100;
const WINDOW = { width: 1280, height: 300 };
const LATE_LINK = '<link rel="stylesheet" media="not all" href="/late.css" onload="this.media=\'all\'">';

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

const treeOffset = (page) => page.evaluate(() => document.querySelector('nav').scrollTop);
// The kept offset as the page script takes it: the newer of the copy in storage and the copy in the name of the tab. Storage alone
// is not enough to read it: a new document now and then gets one without the last write.
const kept = (page) => page.evaluate((key) => {
  const copies = [window.sessionStorage.getItem(key), window.name.slice(`${key}=`.length)]
    .map((text) => /^(\d+):(.+)$/.exec(text || '')).filter((found) => found !== null)
    .sort((a, b) => Number(b[1]) - Number(a[1]));
  return copies.length === 0 ? null : copies[0][2];
}, KEY);
// Both copies, as a write of the page script leaves them.
const putKept = (page) => page.evaluate(([key, copy]) => {
  window.sessionStorage.setItem(key, copy);
  window.name = `${key}=${copy}`;
}, [KEY, `1:${KEPT}`]);
const reachOf = (page) => page.evaluate(() => { const n = document.querySelector('nav'); return n.scrollHeight - n.clientHeight; });

// A page whose route hands out each page of the board changed by `shape(html, style)` and the stylesheet `lateCss` once the test lets it.
// The stylesheet is never late by a timer (under load any fixed delay can run out before the check that needs the stylesheet missing):
// a request for it waits on the gate. The gate starts open (a page that has to load completely, like the seeding one, just loads);
// `hold()` closes it for the requests that follow, `release()` serves every request waiting on it, the next ones included, until `hold()`.
async function scenePage(browser, server, { shape, lateCss }) {
  const context = await browserLib.newContext(browser, WINDOW);
  const page = await context.newPage();
  let release = () => {};
  let gate = Promise.resolve();
  const gateControl = {
    hold() { gate = new Promise((resolve) => { release = resolve; }); },
    release() { release(); },
  };
  // A page route runs before the routes of the context, so only the pages and the late stylesheet are touched here.
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/late.css') {
      await gate;
      // a request of a page that was left meanwhile is gone: serving it fails, which is of no interest to the case
      await route.fulfill({ status: 200, contentType: 'text/css', body: typeof lateCss === 'function' ? lateCss() : lateCss }).catch(() => {});
      return;
    }
    if (!url.pathname.endsWith('.html')) { await route.continue(); return; }
    const response = await route.fetch();
    const html = await response.text();
    const style = /<style>\n([\s\S]*?)\n<\/style>/.exec(html);
    if (style === null) throw new Error('the page of the board has no inline stylesheet: the premise of these cases is gone');
    await route.fulfill({ response, body: shape(html, style) });
  });
  return { context, page, ...gateControl };
}

async function main() {
  const playwright = available('playwright');
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-BRD-32 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-board offset restore cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    return;
  }

  const root = tmp('ui-board-offset-restore');
  fx.build(root, 'web');
  const built = run(BOARD, ['--root', root, 'build'], { cwd: root });
  eq('the board of the fixture project is built (exit)', 0, built.status);
  const server = await browserLib.serveStatic(path.join(root, 'ui-board'));
  const browser = await browserLib.launch();
  const entries = (n) => '<p>further entry</p>'.repeat(n);
  const seed = async (page) => {
    await page.goto(`${server.url}/index.html`);
    await putKept(page);
  };
  try {
    // --- full clamp: the stylesheet is late as a whole
    {
      let css = null;
      const { context, page, hold, release } = await scenePage(browser, server, {
        lateCss: () => css,
        shape: (html, style) => { css = style[1]; return html.replace(style[0], LATE_LINK).replace('</nav>', `${entries(80)}</nav>`); },
      });
      await seed(page);
      hold();
      await page.goto(`${server.url}/index.html`, { waitUntil: 'commit' });
      // the parser is past the end-of-body script (the restore has run against the clamped tree) while the stylesheet is still held
      await page.waitForFunction(() => document.readyState !== 'loading', null, { timeout: 10000 });
      release();
      // the stylesheet is in: the tree has its own height and can scroll
      await page.waitForFunction(() => { const n = document.querySelector('nav'); return n.scrollHeight > n.clientHeight; }, null, { timeout: 10000 });
      check('UI-BRD-32 full clamp: the tree can scroll to the kept offset once the stylesheet is in', (await reachOf(page)) > KEPT, String(await reachOf(page)));
      // bounded wait for a restore after the layout; a page that never restores it leaves the clamp's 0 in place
      await page.waitForFunction((want) => document.querySelector('nav').scrollTop === want, KEPT, { timeout: 3000 }).catch(() => {});
      eq('UI-BRD-32 full clamp: a page whose layout came after its script still stands at the kept offset', KEPT, await treeOffset(page));
      eq('UI-BRD-32 full clamp: and the kept offset itself is not overwritten', String(KEPT), await kept(page));
      // A page left while its tree is still clamped to 0 (the stylesheet not yet in) is left with the tree where the page put it:
      // leaving stores nothing, so the clamp does not replace the kept offset.
      hold();
      await page.goto(`${server.url}/index.html`, { waitUntil: 'commit' });
      await page.waitForSelector('nav', { state: 'attached' });
      eq('UI-BRD-32 full clamp: the tree is clamped to the top while the stylesheet is late', 0, await treeOffset(page));
      await page.goto('about:blank');
      await page.goto(`${server.url}/index.html`, { waitUntil: 'commit' });
      await page.waitForSelector('nav', { state: 'attached' });
      eq('UI-BRD-32 full clamp: a page left while its tree is clamped leaves the kept offset as it was', String(KEPT), await kept(page));
      release();
      await context.close();
    }

    // --- partial clamp: the tree can scroll to PARTIAL when the script runs, the late stylesheet adds the rest of the height
    {
      const plain = await (await browserLib.newContext(browser, WINDOW)).newPage();
      await plain.goto(`${server.url}/index.html`);
      const base = await reachOf(plain);
      await plain.context().close();
      if (base > PARTIAL) throw new Error(`the tree of the fixture board already scrolls ${base}px, more than the ${PARTIAL}px the partial clamp needs: the premise of this case is gone`);
      const { context, page, hold, release } = await scenePage(browser, server, {
        lateCss: '.pad{height:600px !important}',
        shape: (html) => html.replace('<style>', `${LATE_LINK}<style>`).replace('</nav>', `<div class="pad" style="height:${PARTIAL - base}px"></div></nav>`),
      });
      await seed(page);
      hold();
      await page.goto(`${server.url}/index.html`, { waitUntil: 'commit' });
      await page.waitForFunction(() => document.querySelector('nav') !== null && document.querySelector('nav').scrollTop > 0, null, { timeout: 10000 });
      eq('UI-BRD-32 partial clamp: at the end of the body the tree could scroll only part of the way', PARTIAL, await treeOffset(page));
      check('UI-BRD-32 partial clamp: and the page has not loaded yet', (await page.evaluate(() => document.readyState)) !== 'complete');
      // a few frames, so that the scroll event of the clamp has run before the layout is final
      await page.waitForTimeout(300);
      eq('UI-BRD-32 partial clamp: the value the clamp left is not stored over the kept offset', String(KEPT), await kept(page));
      release();
      await page.waitForLoadState('load');
      await page.waitForFunction((want) => document.querySelector('nav').scrollTop === want, KEPT, { timeout: 3000 }).catch(() => {});
      eq('UI-BRD-32 partial clamp: after load the tree stands at the kept offset', KEPT, await treeOffset(page));
      eq('UI-BRD-32 partial clamp: and the kept offset is still the one in storage', String(KEPT), await kept(page));
      await context.close();
    }

    // --- user scroll: the tree can scroll from the start, the user moves it before load
    {
      const { context, page, hold, release } = await scenePage(browser, server, {
        lateCss: '/* nothing but a reason for the load to wait */',
        shape: (html) => html.replace('<style>', `${LATE_LINK}<style>`).replace('</nav>', `${entries(80)}</nav>`),
      });
      // From the moment the user scrolls, both copies keep the kept offset (storage refuses the write, the name is put back below):
      // the restore on load then reads KEPT, so a restore that ignores where the user left the tree moves it, and nothing but the
      // page's own rule can tell the two apart.
      await page.addInitScript(([key]) => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (k === key && window.__holdStorage) return undefined; return set.call(this, k, v); };
      }, [KEY]);
      await seed(page);
      hold();
      await page.goto(`${server.url}/index.html`, { waitUntil: 'commit' });
      await page.waitForFunction((want) => document.querySelector('nav') !== null && document.querySelector('nav').scrollTop === want, KEPT, { timeout: 10000 });
      check('UI-BRD-32 user scroll: the user scrolls the tree before the page has loaded', (await page.evaluate(() => document.readyState)) !== 'complete');
      // let the scroll event of the restore itself run before the user acts
      await page.waitForTimeout(200);
      await page.evaluate(() => {
        window.__holdStorage = true;
        window.__userScrolled = false;
        const nav = document.querySelector('nav');
        nav.addEventListener('scroll', () => { window.__userScrolled = true; });
        nav.scrollTop = 40;
      });
      await page.waitForFunction(() => window.__userScrolled === true, null, { timeout: 5000 });
      await page.evaluate(([key, copy]) => { window.name = `${key}=${copy}`; }, [KEY, `1:${KEPT}`]);
      release();
      await page.waitForLoadState('load');
      // a restore on load would have moved the tree by now
      await page.waitForTimeout(500);
      eq('UI-BRD-32 user scroll: the restore on load leaves the tree where the user put it', 40, await treeOffset(page));
      await context.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  finish('the tree of the board keeps its offset when the layout comes after the page script, whole or in part, and keeps where the user put it, in a real browser');
}

main().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
