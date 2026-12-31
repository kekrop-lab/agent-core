// tests/lib/ui-board-offset-stale-storage-cases.cjs — the cases of tests/ui-board-offset-stale-storage.test.sh (fact UI-BRD-32, Task #1489):
// the tree of the board keeps its offset when the next page finds in sessionStorage what was there before the last write. A real Chromium
// did that now and then on a loaded machine, on a page opened from file://. The browser's own step cannot be held back from a test, so
// its result is made here, over http and from file://. No case relies on a write of one document being seen by the next one: what a
// page finds in a copy is either made stale on purpose or written in that very document, before its page script runs.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright has them). Without them it prints a SKIP line and exits 0,
// unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.

'use strict';

const path = require('path');
const { pathToFileURL } = require('url');
const { eq, check, tmp, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-board-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const BOARD = path.join(stackDir(), 'ui', 'tooling', 'ui-board.cjs');
const browserLib = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));

const KEY = 'ui-board-tree-scroll';
// Short enough that the tree of the fixture board scrolls past the offsets used here (checked below).
const WINDOW = { width: 1280, height: 120 };

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// A stale storage: every page of the top window but the index reads the value as it was before the last write. The value before is
// recorded by every write, on the index too.
function staleStorage(key) {
  if (window !== window.top) return;
  const before = `${key}.before`;
  const get = Storage.prototype.getItem;
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    if (k === key) {
      const old = get.call(this, key);
      if (old === null) this.removeItem(before); else set.call(this, before, old);
    }
    return set.call(this, k, v);
  };
  if (/\/index\.html$/.test(window.location.pathname)) return;
  Storage.prototype.getItem = function (k) { return get.call(this, k === key ? before : k); };
}

// Both copies as the page at `href` finds them: written in that document, before its page script. null leaves a copy as it is.
function seedCopies([key, href, stored, named]) {
  if (window !== window.top || window.location.href !== href) return;
  if (stored !== null) window.sessionStorage.setItem(key, stored);
  if (named !== null) window.name = `${key}=${named}`;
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
    process.stdout.write('SKIP: ui-board offset stale storage cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    return;
  }

  const root = tmp('ui-board-offset-stale-storage');
  fx.build(root, 'web');
  const built = run(BOARD, ['--root', root, 'build'], { cwd: root });
  eq('UI-BRD-32 the board of the fixture project is built (exit)', 0, built.status);
  const out = path.join(root, 'ui-board');
  const server = await browserLib.serveStatic(out);
  const browser = await browserLib.launch();
  try {
    const scenes = [
      ['served over http', (rel) => `${server.url}/${rel}`],
      ['opened from file://', (rel) => pathToFileURL(path.join(out, ...rel.split('/'))).href],
    ];
    for (const [where, url] of scenes) {
      const tab = async () => {
        const context = await browserLib.newContext(browser, WINDOW);
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        return { context, page, errors };
      };
      const open = async (page) => {
        await page.goto(url('index.html'));
        await page.waitForSelector('nav');
        check(`UI-BRD-32 ${where}: the tree can scroll past the offsets used`, (await page.evaluate(() => { const n = document.querySelector('nav'); return n.scrollHeight - n.clientHeight; })) > 120);
      };
      const offset = (page) => page.evaluate(() => document.querySelector('nav').scrollTop);
      // returns once the scroll event of the tree has written the offset
      const scrollTree = async (page, to) => {
        await page.evaluate((v) => { document.querySelector('nav').scrollTop = v; }, to);
        await page.waitForFunction((v) => new RegExp(`[=:]${v}$`).test(window.name), to, { timeout: 5000 });
      };
      const hrefOf = (page, n) => page.evaluate((i) => document.querySelectorAll('nav a[href]')[i].href, n);
      // A DOM click: the click of the driver would scroll the link into view first, which moves the tree itself.
      const openEntry = async (page, n, want) => {
        await Promise.all([page.waitForNavigation(), page.evaluate((i) => document.querySelectorAll('nav a[href]')[i].click(), n)]);
        // bounded: a page that never restores fails the assertion after it with the offset it really has
        await page.waitForFunction((v) => document.querySelector('nav').scrollTop === v, want, { timeout: 3000 }).catch(() => {});
        return offset(page);
      };

      {
        const { context, page, errors } = await tab();
        await page.addInitScript(staleStorage, KEY);
        await open(page);
        await scrollTree(page, 60);
        await scrollTree(page, 120);
        for (const n of [1, 2, 3]) {
          eq(`UI-BRD-32 ${where}, storage stale: after opening the entry ${n + 1} of the tree it stands at the offset it had`, 120, await openEntry(page, n, 120));
        }
        // a page that found its storage stale writes an offset that the next one still takes as the newer
        await scrollTree(page, 80);
        eq(`UI-BRD-32 ${where}, storage stale: a tree scrolled again is left at the new offset`, 80, await openEntry(page, 4, 80));
        eq(`UI-BRD-32 ${where}, storage stale: no page error`, '', errors.join(' | '));
        await context.close();
      }

      // Another document of the tab wrote a higher number after this page read the copies (a page that comes back from the back/forward
      // cache does not run its script again): the next write of this page is numbered above it.
      {
        const { context, page, errors } = await tab();
        await open(page);
        await page.evaluate((key) => { window.name = `${key}=8:60`; }, KEY);
        await scrollTree(page, 30);
        eq(`UI-BRD-32 ${where}, a higher copy written since the page was read: the next write is above it in the name of the tab`, `${KEY}=9:30`, await page.evaluate(() => window.name));
        eq(`UI-BRD-32 ${where}, a higher copy written since the page was read: and in storage`, '9:30', await page.evaluate((key) => window.sessionStorage.getItem(key), KEY));
        eq(`UI-BRD-32 ${where}, a higher copy written since the page was read: no page error`, '', errors.join(' | '));
        await context.close();
      }
      // The same page left with no click and before the scroll event of the tree: that write reaches the next page by storage only.
      // The leaving is fired in the open document and the next page is given what a real one finds, the new copy in storage and the
      // old name: a reload would not do, since it shows the name written while the page was left.
      {
        const { context, page } = await tab();
        await page.addInitScript(() => {
          window.addEventListener('scroll', (e) => { if (e.target && e.target.nodeName === 'NAV') e.stopImmediatePropagation(); }, true);
        });
        await open(page);
        await page.evaluate((key) => {
          window.name = `${key}=8:60`;
          document.querySelector('nav').scrollTop = 30;
          window.dispatchEvent(new Event('pagehide'));
        }, KEY);
        const left = await page.evaluate((key) => window.sessionStorage.getItem(key), KEY);
        eq(`UI-BRD-32 ${where}, a page left with no click below a higher copy: what it stores`, '9:30', left);
        await page.addInitScript(seedCopies, [KEY, await hrefOf(page, 1), left, '8:60']);
        eq(`UI-BRD-32 ${where}, a page left with no click below a higher copy: the next page gets its offset`, 30, await openEntry(page, 1, 30));
        await context.close();
      }

      // The highest number a copy can hold: the write after it must still be one the next page can read.
      {
        const { context, page } = await tab();
        await open(page);
        await page.addInitScript(seedCopies, [KEY, await hrefOf(page, 1), null, '999999999999999:60']);
        eq(`UI-BRD-32 ${where}, the highest order: the offset put back`, 60, await openEntry(page, 1, 60));
        await scrollTree(page, 40);
        eq(`UI-BRD-32 ${where}, the highest order: the count starts again`, `${KEY}=1:40`, await page.evaluate(() => window.name));
        eq(`UI-BRD-32 ${where}, the highest order: and the next page gets the offset`, 40, await openEntry(page, 2, 40));
        await context.close();
      }

      // Which copy the page takes: [the case, what storage holds, what the name of the tab holds, the offset put back, the name after].
      const picks = [
        ['the name of the tab is the newer copy', '4:60', '5:100', 100, '5:100'],
        ['storage is the newer copy (a write made while the page was left)', '6:60', '5:100', 60, '6:60'],
        ['orders compare as numbers', '10:60', '9:100', 60, '10:60'],
        ['on a tie the name of the tab wins', '5:60', '5:100', 100, '5:100'],
        ['storage holds the old format', '60', '5:100', 100, '5:100'],
        ['storage holds garbage', 'garbage', '5:100', 100, '5:100'],
        ['the name of the tab holds the old format', '5:60', '100', 60, '5:60'],
        ['the name of the tab holds garbage', '5:60', '7:1e2x', 60, '5:60'],
        ['neither copy can be read', '60', 'garbage', 0, 'garbage'],
        ['storage holds an order that is not a safe integer', '9007199254740993:60', '5:100', 100, '5:100'],
        ['the name of the tab holds an order that is not a safe integer', '5:60', '99999999999999999999:100', 60, '5:60'],
      ];
      for (const [name, stored, named, want, after] of picks) {
        const { context, page, errors } = await tab();
        await open(page);
        await page.addInitScript(seedCopies, [KEY, await hrefOf(page, 1), stored, named]);
        eq(`UI-BRD-32 ${where}, ${name}: the offset put back`, want, await openEntry(page, 1, want));
        eq(`UI-BRD-32 ${where}, ${name}: the name of the tab`, `${KEY}=${after}`, await page.evaluate(() => window.name));
        // the page still works, and its own write is newer than whatever it could read
        await scrollTree(page, 40);
        const order = want === 0 ? 1 : Number(after.split(':')[0]) + 1;
        eq(`UI-BRD-32 ${where}, ${name}: the next write is newer than the copy taken`, `${KEY}=${order}:40`, await page.evaluate(() => window.name));
        eq(`UI-BRD-32 ${where}, ${name}: and storage carries the same`, `${order}:40`, await page.evaluate((key) => window.sessionStorage.getItem(key), KEY));
        eq(`UI-BRD-32 ${where}, ${name}: no page error`, '', errors.join(' | '));
        await context.close();
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  finish('a page whose sessionStorage is stale or unreadable puts back the newer copy of the offset, in a real browser');
}

main().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
