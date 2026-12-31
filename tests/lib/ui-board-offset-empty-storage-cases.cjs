// tests/lib/ui-board-offset-empty-storage-cases.cjs — the cases of tests/ui-board-offset-empty-storage.test.sh (fact UI-BRD-32, Task #1441):
// the tree of the board keeps its offset when the next page finds sessionStorage empty. A real Chromium did that now and then on a loaded
// machine, on a page opened from file://: the new document read an empty storage for as long as it lived, although the value was written
// long before (a reload saw it again), so the tree stayed at the top (expected 120, got 0). The browser's own step cannot be held back
// from a test, so its result is made here: every page but the index reads nothing from storage (or storage refuses every call), over
// http and from file://.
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

// The storage of every page of the top window but the index: `empty` answers no value, `refused` throws on every call.
function breakStorage([key, how]) {
  if (window !== window.top || /\/index\.html$/.test(window.location.pathname)) return;
  const get = Storage.prototype.getItem;
  const set = Storage.prototype.setItem;
  Storage.prototype.getItem = function (k) {
    if (k !== key) return get.call(this, k);
    if (how === 'refused') throw new Error('storage refused');
    return null;
  };
  Storage.prototype.setItem = function (k, v) {
    if (k === key && how === 'refused') throw new Error('storage refused');
    return set.call(this, k, v);
  };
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
    process.stdout.write('SKIP: ui-board offset empty storage cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    return;
  }

  const root = tmp('ui-board-offset-empty-storage');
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
      const tab = async (how) => {
        const context = await browserLib.newContext(browser, WINDOW);
        const page = await context.newPage();
        if (how !== null) await page.addInitScript(breakStorage, [KEY, how]);
        await page.goto(url('index.html'));
        await page.waitForSelector('nav');
        check(`UI-BRD-32 ${where}: the tree can scroll past the offsets used`, (await page.evaluate(() => { const n = document.querySelector('nav'); return n.scrollHeight - n.clientHeight; })) > 120);
        return { context, page };
      };
      const offset = (page) => page.evaluate(() => document.querySelector('nav').scrollTop);
      // For an offset that travels by storage alone: the new document may get a storage without the last write for as long as it
      // lives (not the board's doing), and a reload sees it. A reload of a tree nobody moved writes nothing, so an offset that was
      // never stored stays missing however often the page is reloaded. A reload also shows a name written while a page was left,
      // so this reads that the offset was stored on leaving, not by which copy it arrived.
      const storedOffset = async (page, want) => {
        for (let attempt = 0; attempt < 5; attempt++) {
          await page.waitForFunction((v) => document.querySelector('nav').scrollTop === v, want, { timeout: 2000 }).catch(() => {});
          if (await offset(page) === want) break;
          await page.reload();
        }
        return offset(page);
      };
      const scrollTree = (page, to) => page.evaluate((v) => { document.querySelector('nav').scrollTop = v; }, to);
      // A DOM click: the click of the driver would scroll the link into view first, which moves the tree itself.
      const openEntry = async (page, n, want) => {
        await Promise.all([page.waitForNavigation(), page.evaluate((i) => document.querySelectorAll('nav a[href]')[i].click(), n)]);
        // bounded: a page that never restores fails the assertion after it with the offset it really has
        await page.waitForFunction((v) => document.querySelector('nav').scrollTop === v, want, { timeout: 3000 }).catch(() => {});
        return offset(page);
      };

      for (const how of ['empty', 'refused']) {
        const { context, page } = await tab(how);
        eq(`UI-BRD-32 ${where}, storage ${how}: a page opened with no kept offset starts the tree at the top`, 0, await offset(page));
        await scrollTree(page, 120);
        for (const n of [1, 2, 3]) {
          eq(`UI-BRD-32 ${where}, storage ${how}: after opening the entry ${n + 1} of the tree it stands at the offset it had`, 120, await openEntry(page, n, 120));
        }
        // the offset the user leaves on a page whose storage answers nothing is the one the next page gets
        await scrollTree(page, 80);
        eq(`UI-BRD-32 ${where}, storage ${how}: a tree scrolled again is left at the new offset`, 80, await openEntry(page, 4, 80));
        await context.close();
      }

      // A page left with no click on the tree and before the scroll event of the tree was delivered: leaving it stores the offset.
      {
        const { context, page } = await tab(null);
        await page.addInitScript(() => {
          window.addEventListener('scroll', (e) => { if (e.target && e.target.nodeName === 'NAV') e.stopImmediatePropagation(); }, true);
        });
        await openEntry(page, 1, 0);
        await scrollTree(page, 120);
        await Promise.all([page.waitForNavigation(), page.evaluate(() => { window.location.href = document.querySelectorAll('nav a[href]')[2].href; })]);
        eq(`UI-BRD-32 ${where}: a page left with no click before the scroll event of the tree passes the offset on`, 120, await storedOffset(page, 120));
        await context.close();
      }

      // A click on an entry of the tree writes the name of the tab: with the scroll event of the tree not delivered and storage
      // empty, nothing else passes the offset on.
      {
        const { context, page } = await tab('empty');
        await page.addInitScript(() => {
          window.addEventListener('scroll', (e) => { if (e.target && e.target.nodeName === 'NAV') e.stopImmediatePropagation(); }, true);
        });
        await openEntry(page, 1, 0);
        await scrollTree(page, 120);
        eq(`UI-BRD-32 ${where}: an entry clicked before the scroll event of the tree stands at the offset it had, storage empty`, 120, await openEntry(page, 2, 120));
        await context.close();
      }

      // The newer copy in storage counts before what the tab carries. It is written in the document that reads it, before its page
      // script: a write made by hand in one document is not always seen by the next one.
      {
        const { context, page } = await tab(null);
        await scrollTree(page, 120);
        eq(`UI-BRD-32 ${where}: the offset is kept`, 120, await openEntry(page, 1, 120));
        const seed = async (n, copy) => page.addInitScript(([key, href, value]) => {
          if (window === window.top && window.location.href === href) window.sessionStorage.setItem(key, value);
        }, [KEY, await page.evaluate((i) => document.querySelectorAll('nav a[href]')[i].href, n), copy]);
        await seed(2, '1000:60');
        eq(`UI-BRD-32 ${where}: the offset in storage is the one put back`, 60, await openEntry(page, 2, 60));
        const name = () => page.evaluate(() => window.name);
        eq(`UI-BRD-32 ${where}: the offset put back from storage is carried in the name of the tab`, `${KEY}=1000:60`, await name());
        // what is carried is the value read, not where a tree too short for it stops
        await seed(3, '2000:9000');
        await openEntry(page, 3, 9000);
        check(`UI-BRD-32 ${where}: the tree cannot scroll to the value read`, (await offset(page)) < 9000);
        eq(`UI-BRD-32 ${where}: the name of the tab keeps the value read, not the clamped one`, `${KEY}=2000:9000`, await name());
        await context.close();
      }

      // A name the tab already has is not the board's to overwrite; storage alone keeps the offset then.
      {
        const { context, page } = await tab(null);
        await page.evaluate(() => { window.name = 'a-name-given-by-the-opener'; });
        await scrollTree(page, 120);
        await openEntry(page, 1, 120);
        eq(`UI-BRD-32 ${where}: a tab with a name of its own keeps the offset too`, 120, await storedOffset(page, 120));
        eq(`UI-BRD-32 ${where}: and keeps its name`, 'a-name-given-by-the-opener', await page.evaluate(() => window.name));
        await context.close();
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  finish('an entry opened on a page whose storage answers nothing stands at the offset the tree had, in a real browser');
}

main().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
