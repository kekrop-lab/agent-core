// tests/lib/ui-board-frames-browser-cases.cjs — the cases of tests/ui-board-frames-browser.test.sh (Task #1271; facts UI-BRD-99, UI-BRD-100, UI-BRD-101,
// UI-BRD-102): when the frames of the board load, in a REAL Chromium, on a board that stack/ui/tooling/ui-board.cjs builds with --changes over the git
// fixture of tests/lib/ui-board-changes-world.cjs. The two Storybooks are stand-ins whose story page counts its own loads in the page that holds it
// (`window.__loads`, by build and story id), so "loaded once" is a number and not a guess. The page is served over http: the counter is written
// across a frame boundary, which a frame opened from file:// does not allow.
//   - the changes page: a section in view has its frames loaded, a section out of view has none, with no src and the size the frame has once loaded
//   - the before and the after frame of a state have a src together or none of them has
//   - scrolling a section into view loads its frames once; scrolling away and back, and the width switch, load nothing a second time; a width
//     chosen before the load is the width the frame loads at
//   - an entity page: the frames of the selected state are loaded and those of the others are not; showing a state loads it once and every later
//     switch and the width switch leave the count at 1
//   - two builds of the same tree are byte-identical
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright has them). Without them it prints a SKIP line and exits 0,
// unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const w = require('./ui-board-changes-world.cjs');
const { stackDir } = require('./ui-layers.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const BOARD = path.join(stackDir(), 'ui', 'tooling', 'ui-board.cjs');
const STUB = path.join(__dirname, 'ui-board-browser-stub.cjs');
const browserLib = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const P = w.P;

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

const STORIES = {
  'icon--default': { ds: 'DS-ICON', state: 'default' },
  'main--default': { screen: P.main, state: 'default' },
  'main--compact': { screen: P.main, state: 'compact' },
  'home--default': { screen: P.home, state: 'default' },
  'home--empty': { screen: P.home, state: 'empty' },
  'lost--default': { screen: P.lost, state: 'default' },
  'settings--default': { screen: P.settings, state: 'default' },
};
const BEFORE_IDS = Object.keys(STORIES).filter((id) => id !== 'main--compact' && id !== 'lost--default');
const FRAME_HEIGHT = 360;

// A stand-in Storybook: its story page counts its own load in the page that holds it, under "<build> <story id>".
function storybook(root, dir, ids, build) {
  const entries = {};
  ids.forEach((id, i) => { entries[`e${i}`] = { id, type: 'story', name: id, importPath: './src/x.stories.tsx' }; });
  put(root, `${dir}/index.json`, { v: 5, entries });
  put(root, `${dir}/iframe.html`, `<!doctype html>\n<html><head><meta charset="utf-8"><title>${build}</title></head><body><p id="who"></p>\n<script>\nvar id = new URLSearchParams(location.search).get('id');\ndocument.getElementById('who').textContent = '${build} ' + id;\nvar top2 = window.parent;\ntop2.__loads = top2.__loads || {};\ntop2.__loads['${build} ' + id] = (top2.__loads['${build} ' + id] || 0) + 1;\n</script></body></html>\n`);
}

function built(root) {
  fs.rmSync(path.join(root, 'ui-board'), { recursive: true, force: true });
  const table = path.join(tmp('ui-board-frames-browser-stub'), 'stub.json');
  fs.writeFileSync(table, JSON.stringify({ stories: STORIES }));
  const r = cp.spawnSync(process.execPath, ['--require', STUB, BOARD, '--root', root, 'build', '--build-time', '2026-12-02T10:20:30Z', '--storybook', 'sb', '--changes', 'main',
    '--before-storybook', 'sb-before', '--before-commit', 'abcdef0123456789'],
  { encoding: 'utf8', cwd: root, env: Object.assign({}, process.env, { UI_BOARD_STUB: table }) });
  return { status: r.status, stderr: r.stderr, out: path.join(root, 'ui-board') };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const playwright = available('playwright');
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-BRD-99 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-board frame loading browser cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    return;
  }

  const root = w.world({ boardWidths: [390, 1280] });
  storybook(root, 'sb', Object.keys(STORIES), 'after');
  storybook(root, 'sb-before', BEFORE_IDS, 'before');
  const first = built(root);
  eq('UI-BRD-99 the board is built (exit)', 0, first.status);
  const dirOne = path.join(tmp('ui-board-frames-browser-copy'), 'one');
  fs.cpSync(first.out, dirOne, { recursive: true });
  const second = built(root);
  eq('UI-BRD-102 the same tree is built a second time (exit)', 0, second.status);
  for (const rel of ['changes.html', `entities/${P.home}.html`]) {
    eq(`UI-BRD-102 ${rel} is byte-identical in two builds of the same tree`, fs.readFileSync(path.join(dirOne, ...rel.split('/'))).toString('hex'), fs.readFileSync(path.join(second.out, ...rel.split('/'))).toString('hex'));
  }

  const server = await browserLib.serveStatic(dirOne);
  const browser = await browserLib.launch();
  try {
    // ---- the changes page
    const context = await browserLib.newContext(browser, { width: 1600, height: 900 });
    const page = await context.newPage();
    await page.goto(`${server.url}/changes.html`);
    await page.waitForSelector('[data-changes-entity]');
    const sections = page.locator('[data-changes-entity]');
    const count = await sections.count();
    check('UI-BRD-99 the fixture lists enough sections for one to lie out of view', count >= 4, String(count));
    const last = sections.nth(count - 1);
    const lastButOne = sections.nth(count - 2);
    const srcState = (section) => section.locator('iframe').evaluateAll((fs2) => fs2.map((f) => f.hasAttribute('src')));
    const loadsOf = () => page.evaluate(() => JSON.stringify(window.__loads || {}));
    // The first section is in view: its frames get their src (the observer answers after the first layout).
    await sections.nth(0).locator('iframe').first().evaluate((f) => new Promise((resolve) => {
      const tick = () => (f.hasAttribute('src') ? resolve() : setTimeout(tick, 20));
      tick();
    }));
    check('UI-BRD-99 a section in view has every frame loaded', (await srcState(sections.nth(0))).every(Boolean));
    const lastOffset = await last.evaluate((s) => s.getBoundingClientRect().top);
    check('UI-BRD-99 the last section lies out of view on opening', lastOffset > 900, String(lastOffset));
    const unshown = await srcState(last);
    check('UI-BRD-99 a section out of view has frames and none of them has a src', unshown.length > 0 && unshown.every((has) => !has), JSON.stringify(unshown));
    const placeholder = await last.locator('iframe').evaluateAll((fs2) => fs2.map((f) => [Math.round(f.getBoundingClientRect().width), Math.round(f.getBoundingClientRect().height)]));
    eq('UI-BRD-99 a frame not loaded yet has the default height', JSON.stringify(placeholder.map(() => FRAME_HEIGHT)), JSON.stringify(placeholder.map((x) => x[1])));
    const opened = JSON.parse(await loadsOf());
    const openedCount = Object.keys(opened).length;

    // UI-BRD-101: with a src on every frame of the section in view and none out of view, no state has one side started and the other not.
    const perState = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-changes-state]')).map((s) => {
      const fs2 = Array.from(s.querySelectorAll('iframe'));
      return fs2.filter((f) => f.hasAttribute('src')).length === 0 || fs2.every((f) => f.hasAttribute('src'));
    }));
    check('UI-BRD-101 on opening, in every state the before and the after frame are both started or neither is', (await perState()).every(Boolean));

    // a width chosen before the load is the width the frame loads at (UI-BRD-100); the click is made in the page, so that nothing scrolls
    await lastButOne.locator('[data-board-width="390"]').evaluate((b) => b.click());
    const chosenBefore = await srcState(lastButOne);
    check('UI-BRD-100 choosing a width on a section out of view loads none of its frames', chosenBefore.every((has) => !has), JSON.stringify(chosenBefore));
    const chosenWidths = await lastButOne.locator('iframe').evaluateAll((fs2) => fs2.map((f) => Math.round(f.getBoundingClientRect().width)));
    eq('UI-BRD-100 and sets the width its frames will load at', JSON.stringify(chosenWidths.map(() => 390)), JSON.stringify(chosenWidths));

    await last.scrollIntoViewIfNeeded();
    await last.locator('iframe').last().evaluate((f) => new Promise((resolve) => {
      const tick = () => (f.hasAttribute('src') ? resolve() : setTimeout(tick, 20));
      tick();
    }));
    await sleep(300);
    check('UI-BRD-99 scrolling the section into view gives every frame of it a src', (await srcState(last)).every(Boolean));
    const sizeLoaded = await last.locator('iframe').evaluateAll((fs2) => fs2.map((f) => [Math.round(f.getBoundingClientRect().width), Math.round(f.getBoundingClientRect().height)]));
    eq('UI-BRD-99 a frame has the same size before and after its load, so the layout does not jump', JSON.stringify(placeholder), JSON.stringify(sizeLoaded));
    check('UI-BRD-101 and the before and the after frame of every state of the page are started together', (await perState()).every(Boolean));
    await lastButOne.scrollIntoViewIfNeeded();
    await sleep(300);
    const loadedKeys = Object.entries(JSON.parse(await loadsOf()));
    check('UI-BRD-99 showing the last two sections loaded stories the opening of the page had not', loadedKeys.length > openedCount, JSON.stringify(loadedKeys));
    check('UI-BRD-99 UI-BRD-100 every story loaded once so far, those of the section that took its width before the load included', loadedKeys.every(([, n]) => n === 1), JSON.stringify(loadedKeys));
    const loadedWidths = await lastButOne.locator('iframe').evaluateAll((fs2) => fs2.map((f) => Math.round(f.getBoundingClientRect().width)));
    eq('UI-BRD-100 the section that took its width before the load has it after', JSON.stringify(loadedWidths.map(() => 390)), JSON.stringify(loadedWidths));

    // away and back, and the width switch: no second load
    await sections.nth(0).scrollIntoViewIfNeeded();
    await last.scrollIntoViewIfNeeded();
    await sections.nth(0).scrollIntoViewIfNeeded();
    await last.locator('[data-board-width="390"]').click();
    await last.locator('[data-board-width="1280"]').click();
    await sleep(300);
    const after = Object.entries(JSON.parse(await loadsOf()));
    check('UI-BRD-100 scrolling away and back and switching the width load no story a second time', after.length === loadedKeys.length && after.every(([, n]) => n === 1), JSON.stringify(after));
    const widths = await last.locator('iframe').evaluateAll((fs2) => fs2.map((f) => Math.round(f.getBoundingClientRect().width)));
    eq('UI-BRD-100 the width switch resized the loaded frames in place', JSON.stringify(widths.map(() => 1280)), JSON.stringify(widths));
    await context.close();

    // ---- an entity page
    const ctx2 = await browserLib.newContext(browser, { width: 1600, height: 900 });
    const entity = await ctx2.newPage();
    await entity.goto(`${server.url}/entities/${P.home}.html`);
    await entity.waitForSelector('[data-state-panel]');
    const panelSrc = (i) => entity.locator('[data-state-panel]').nth(i).locator('iframe').evaluateAll((fs2) => fs2.map((f) => f.hasAttribute('src')));
    const entityLoads = () => entity.evaluate(() => JSON.stringify(window.__loads || {}));
    const settledLoads = async (expected) => {
      for (let i = 0; i < 100; i += 1) {
        if (Object.keys(JSON.parse(await entityLoads())).length >= expected) break;
        await sleep(50);
      }
      await sleep(200);
      return JSON.parse(await entityLoads());
    };
    const p0 = await panelSrc(0);
    const p1 = await panelSrc(1);
    check('UI-BRD-99 the frames of the selected state have a src', p0.length > 0 && p0.every(Boolean), JSON.stringify(p0));
    check('UI-BRD-99 the frames of a state not selected have none, and they exist', p1.length > 0 && p1.every((has) => !has), JSON.stringify(p1));
    eq('UI-BRD-99 only the story of the selected state has loaded, once', JSON.stringify({ 'after home--default': 1 }), JSON.stringify(await settledLoads(1)));
    const buttons = entity.locator('[data-state-button]');
    await buttons.nth(1).click();
    check('UI-BRD-99 selecting the state gives its frames a src', (await panelSrc(1)).every(Boolean));
    eq('UI-BRD-99 and its story loads once', JSON.stringify({ 'after home--default': 1, 'after home--empty': 1 }), JSON.stringify(await settledLoads(2)));
    for (const i of [0, 1, 0, 1]) await buttons.nth(i).click();
    await entity.locator('[data-board-width="390"]').click();
    await entity.locator('[data-board-width="1280"]').click();
    eq('UI-BRD-100 switching away and back and the width switch leave every count at 1', JSON.stringify({ 'after home--default': 1, 'after home--empty': 1 }), JSON.stringify(await settledLoads(2)));
    const entityWidths = await entity.locator('[data-state-panel]:not([hidden]) iframe').evaluateAll((fs2) => fs2.map((f) => Math.round(f.getBoundingClientRect().width)));
    eq('UI-BRD-100 the loaded frames of the shown state took the width in place', JSON.stringify(entityWidths.map(() => 1280)), JSON.stringify(entityWidths));
    await ctx2.close();
  } finally {
    await browser.close();
    await server.close();
  }
  finish('a frame of the board has no src until it is first shown, loads once when its state is selected or its section scrolls into view, is never loaded a second time by switching, scrolling or the width switch, the before and the after frame of a state start together, and two builds are byte-identical, in a real browser');
}

main().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
