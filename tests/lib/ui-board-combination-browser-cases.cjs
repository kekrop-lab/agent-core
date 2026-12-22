// tests/lib/ui-board-combination-browser-cases.cjs — the cases of tests/ui-board-combinations-browser.test.sh (Task #1261; facts UI-BRD-7, UI-BRD-35,
// UI-BRD-80, UI-BRD-87, UI-BRD-88): the page of a web element with a combination in a REAL Chromium, on a board that stack/ui/tooling/ui-board.cjs builds
// over a stand-in Storybook index (the browser of the lookup is the stub of tests/lib/ui-board-browser-stub.cjs; the page is then opened in the real one).
//   - choosing the combination shows its panel alone, and the width switch keeps it selected while it sets the width of both its frames
//   - the composed sample of the combination is rendered from its own page, with the stylesheet found through the base of the page, and its frame is as
//     high as its content, to the pixel, with no scrollbar
// Every case runs on the board served over http and opened from file://.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright has them). Without them it prints a SKIP line and exits 0,
// unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { pathToFileURL } = require('url');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const { TOG, world } = require('./combination-world.cjs');
const { stackDir } = require('./ui-layers.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const BOARD = path.join(stackDir(), 'ui', 'tooling', 'ui-board.cjs');
const STUB = path.join(__dirname, 'ui-board-browser-stub.cjs');
const browserLib = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// The stories of the board: the four states of the toggle and one story that names the combination of two of them.
const STORIES = {
  'tog--default': { ds: 'DS-TOG', state: 'default' },
  'tog--secondary': { ds: 'DS-TOG', state: 'secondary' },
  'tog--pressed': { ds: 'DS-TOG', state: 'pressed' },
  'tog--loud': { ds: 'DS-TOG', state: 'loud' },
  'tog--combo': { ds: 'DS-TOG', state: 'pressed,secondary' },
};
const TOKEN = 'secondary,pressed';

function project() {
  // The root of the toggle is 70 px high, so that the composed sample has a content height of its own to the pixel.
  const root = world({ css: 'body { margin: 0; }\n.tog { display: block; height: 70px; width: 40px; }\n.tog-secondary { background: rgb(0, 255, 0); }\n' });
  put(root, '.claude/ui-web.json', { viewport: '640x480', channelTolerance: 0, pixelTolerance: 0, boardWidths: [390, 1280] });
  const entries = {};
  Object.keys(STORIES).forEach((id, i) => { entries[`e${i}`] = { id, type: 'story', name: id, importPath: './src/tog/tog.stories.tsx' }; });
  put(root, 'sb/index.json', { v: 5, entries });
  put(root, 'sb/iframe.html', '<!doctype html><title>storybook</title><p>story</p>\n');
  return root;
}

async function main() {
  const playwright = available('playwright');
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-BRD-87 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-board combination browser cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    return;
  }

  const root = project();
  const table = path.join(tmp('ui-board-combination-browser-stub'), 'stub.json');
  fs.writeFileSync(table, JSON.stringify({ stories: STORIES }));
  const built = cp.spawnSync(process.execPath, ['--require', STUB, BOARD, '--root', root, 'build', '--build-time', '2026-12-02T10:20:30Z', '--storybook', 'sb'],
    { encoding: 'utf8', cwd: root, env: Object.assign({}, process.env, { UI_BOARD_STUB: table }) });
  eq('UI-BRD-86 the board with the combination story is built (exit)', 0, built.status);
  const out = path.join(root, 'ui-board');
  const server = await browserLib.serveStatic(out);
  const browser = await browserLib.launch();
  try {
    const scenes = [
      ['served over http', (rel) => `${server.url}/${rel}`],
      ['opened from file://', (rel) => pathToFileURL(path.join(out, ...rel.split('/'))).href],
    ];
    for (const [where, url] of scenes) {
      const context = await browserLib.newContext(browser, { width: 1280, height: 800 });
      const page = await context.newPage();
      await page.goto(url(`entities/${TOG}.html`));
      await page.waitForSelector('[data-state-panel]');
      const shown = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-state-panel]')).map((p) => !p.hidden));
      const pressed = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-state-button]')).map((b) => b.getAttribute('aria-pressed')));
      const names = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-state-button]')).map((b) => b.textContent));
      eq(`UI-BRD-7 UI-BRD-86 ${where}: the switcher holds the four states and then the combination`, JSON.stringify(['default', 'secondary', 'pressed', 'loud', TOKEN]), JSON.stringify(await names()));
      await page.click('[data-state-button]:nth-of-type(5)');
      eq(`UI-BRD-7 ${where}: choosing the combination shows its panel alone`, JSON.stringify([false, false, false, false, true]), JSON.stringify(await shown()));
      eq(`UI-BRD-7 ${where}: and presses its button`, JSON.stringify(['false', 'false', 'false', 'false', 'true']), JSON.stringify(await pressed()));

      // UI-BRD-80, UI-BRD-87: the width switch keeps the combination selected and sets the width of both its frames
      const frameWidths = () => page.evaluate(() => Array.from(Array.from(document.querySelectorAll('[data-state-panel]')).find((p) => !p.hidden).querySelectorAll('iframe')).map((f) => f.getBoundingClientRect().width));
      await page.click('[data-board-width="390"]');
      eq(`UI-BRD-80 UI-BRD-87 ${where}: the width switch sets the width of the story frame and of the composed sample frame of the combination`, JSON.stringify([390, 390]), JSON.stringify(await frameWidths()));
      eq(`UI-BRD-80 UI-BRD-87 ${where}: and keeps the combination selected`, JSON.stringify([false, false, false, false, true]), JSON.stringify(await shown()));
      eq(`UI-BRD-80 UI-BRD-87 ${where}: with its button pressed`, JSON.stringify(['false', 'false', 'false', 'false', 'true']), JSON.stringify(await pressed()));
      await page.click('[data-board-width=""]');
      const back = await frameWidths();
      check(`UI-BRD-80 ${where}: page width gives both frames the width they have when the page opens, which is no longer 390`, back.length === 2 && back.every((w) => w !== 390 && w === back[0]), JSON.stringify(back));
      eq(`UI-BRD-80 UI-BRD-87 ${where}: the combination is still the selected one`, JSON.stringify([false, false, false, false, true]), JSON.stringify(await shown()));

      // UI-BRD-88, UI-BRD-35: the composed sample is rendered from its own page, and its frame is as high as its content
      const el = (await page.$$('[data-state-panel]:not([hidden]) iframe'))[1];
      const frame = await el.contentFrame();
      eq(`UI-BRD-88 ${where}: the composed sample shows the state of secondary on its root`, 'tog tog-secondary', await frame.evaluate(() => document.querySelector('[data-ds]').className));
      eq(`UI-BRD-88 ${where}: and the stylesheet of the sample is applied through the base of the page`, '70px', await frame.evaluate(() => getComputedStyle(document.querySelector('[data-ds]')).height));
      let last = null;
      for (let i = 0; i < 50; i++) {
        const view = await frame.evaluate(() => { const d = document.documentElement; return { content: Math.max(d.scrollHeight, Math.ceil(d.getBoundingClientRect().height)), client: d.clientHeight, scroll: d.scrollHeight }; });
        const own = await el.evaluate((e) => ({ height: e.getBoundingClientRect().height, scrolling: e.getAttribute('scrolling') }));
        last = { frame: own.height, content: view.content, noScroll: view.scroll <= view.client, scrolling: own.scrolling };
        if (own.scrolling === 'no' && own.height === view.content) break;
        await page.waitForTimeout(100);
      }
      check(`UI-BRD-35 UI-BRD-88 ${where}: the frame of the composed sample is as high as its content, to the pixel, with no scrollbar`, last.frame === last.content && last.noScroll && last.scrolling === 'no' && last.content >= 70, JSON.stringify(last));
      await context.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  finish('the page of a web element keeps a selected combination selected through the width switch, sets the width of both its frames, and renders its composed sample as high as its content, in a real browser');
}

main().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
