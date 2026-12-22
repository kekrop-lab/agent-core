// tests/lib/ui-board-changes-browser-cases.cjs — the cases of tests/ui-board-changes-browser.test.sh (Task #1267; facts UI-BRD-90, UI-BRD-92, UI-BRD-93,
// UI-BRD-96, UI-BRD-97): the changes page of the board in a REAL Chromium, on a board that stack/ui/tooling/ui-board.cjs builds with --changes over the git
// fixture of tests/lib/ui-board-changes-world.cjs (one element changed on a branch; the browser of the story lookup is the stub of
// tests/lib/ui-board-browser-stub.cjs, the page is then opened in the real one). The two Storybooks are stand-ins whose story page writes which build it is
// and which story it was asked for, so a frame is proven to render the build it should.
//   - the page lists the changed element and every screen and layout that uses it, and each state has a before frame and an after frame that show the
//     before build and the build of the merge request, each for the story of the state
//   - a state that is not in the before build shows the one line in place of the before frame
//   - the width switch of an entity sets the width of the before and the after frame of every state of it together, and of no other entity
//   - a build with no before shows the reason line for every state, with the after frames in place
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
// The layout state `compact` and the screen `lost` are new in the merge request: the before build has no story for them.
const BEFORE_IDS = Object.keys(STORIES).filter((id) => id !== 'main--compact' && id !== 'lost--default');
const NOT_IN_BEFORE = 'Before: not available (not in the default-branch Storybook)';
const PAGE_WIDTH = 640;

// A stand-in Storybook: its story page writes the name of the build and the id it was asked for.
function storybook(root, dir, ids, build) {
  const entries = {};
  ids.forEach((id, i) => { entries[`e${i}`] = { id, type: 'story', name: id, importPath: './src/x.stories.tsx' }; });
  put(root, `${dir}/index.json`, { v: 5, entries });
  put(root, `${dir}/iframe.html`, `<!doctype html>\n<html><head><meta charset="utf-8"><title>${build}</title></head><body><p id="who"></p>\n<script>document.getElementById('who').textContent = '${build} ' + new URLSearchParams(location.search).get('id');</script></body></html>\n`);
}

function built(root, args) {
  fs.rmSync(path.join(root, 'ui-board'), { recursive: true, force: true });
  const table = path.join(tmp('ui-board-changes-browser-stub'), 'stub.json');
  fs.writeFileSync(table, JSON.stringify({ stories: STORIES }));
  const r = cp.spawnSync(process.execPath, ['--require', STUB, BOARD, '--root', root, 'build', '--build-time', '2026-12-02T10:20:30Z', '--storybook', 'sb', '--changes', 'main', ...args],
    { encoding: 'utf8', cwd: root, env: Object.assign({}, process.env, { UI_BOARD_STUB: table }) });
  return { status: r.status, stderr: r.stderr, out: path.join(root, 'ui-board') };
}

async function main() {
  const playwright = available('playwright');
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-BRD-90 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-board changes page browser cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    return;
  }

  const root = w.world({ boardWidths: [390, 1280] });
  storybook(root, 'sb', Object.keys(STORIES), 'after');
  storybook(root, 'sb-before', BEFORE_IDS, 'before');
  const withBefore = built(root, ['--before-storybook', 'sb-before', '--before-commit', 'abcdef0123456789']);
  eq('UI-BRD-90 the board with the changes page is built (exit)', 0, withBefore.status);
  // The second board of the same tree, with no before, is built into the same place, so the first is kept apart to open both.
  const withBeforeDir = path.join(tmp('ui-board-changes-browser-copy'), 'with-before');
  fs.cpSync(withBefore.out, withBeforeDir, { recursive: true });
  const missing = built(root, ['--before-missing', 'no build yet']);
  eq('UI-BRD-93 the board with no before is built (exit)', 0, missing.status);

  const servers = [await browserLib.serveStatic(withBeforeDir), await browserLib.serveStatic(missing.out)];
  const browser = await browserLib.launch();
  try {
    const boards = [
      ['with a before', withBeforeDir, servers[0]],
      ['with no before', missing.out, servers[1]],
    ];
    for (const [which, dir, server] of boards) {
      const scenes = [
        ['served over http', (rel) => `${server.url}/${rel}`],
        ['opened from file://', (rel) => pathToFileURL(path.join(dir, ...rel.split('/'))).href],
      ];
      for (const [where, url] of scenes) {
        const label = `${which}, ${where}`;
        const context = await browserLib.newContext(browser, { width: 1600, height: 900 });
        const page = await context.newPage();
        await page.goto(url('index.html'));
        await page.waitForSelector('[data-changes-entity]');
        const sectionPaths = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-changes-entity] h2 a')).map((a) => a.textContent));
        eq(`UI-BRD-90 UI-BRD-91 ${label}: index.html opens on the changes page, which lists the changed element and the screens and layouts that use it, in byte order of path`, JSON.stringify(w.CHANGED_BY_ICON), JSON.stringify(await sectionPaths()));
        const firstLink = await page.evaluate(() => document.querySelector('main a').getAttribute('href'));
        eq(`UI-BRD-90 ${label}: the first link of the content is the link to the delta page`, 'delta.html', firstLink);
        const sectionOf = (p) => page.locator('[data-changes-entity]', { has: page.locator(`h2 a[href="entities/${p}.html"]`) });
        // The text a frame shows, once its story page has written it.
        const frameText = async (handle) => {
          // a frame of a section out of view has no src until the section scrolls into view (UI-BRD-99)
          await handle.scrollIntoViewIfNeeded();
          const frame = await handle.contentFrame();
          await frame.waitForFunction(() => document.getElementById('who') && document.getElementById('who').textContent !== '');
          return frame.evaluate(() => document.getElementById('who').textContent);
        };
        const framesOf = async (p) => sectionOf(p).locator('iframe').elementHandles();
        const widthsOf = async (p) => (await sectionOf(p).locator('iframe').evaluateAll((fs2) => fs2.map((f) => Math.round(f.getBoundingClientRect().width))));

        // UI-BRD-92, UI-BRD-93: the frames of a state
        const hasBefore = which === 'with a before';
        const homeFrames = await framesOf(P.home);
        if (hasBefore) {
          eq(`UI-BRD-92 ${label}: each of the two states of a screen has a before frame and an after frame, the before one first`, 4, homeFrames.length);
          eq(`UI-BRD-92 ${label}: the before frame renders the before build for the story of the state and the after frame the build of the merge request`, JSON.stringify(['before home--default', 'after home--default', 'before home--empty', 'after home--empty']), JSON.stringify(await Promise.all(homeFrames.map(frameText))));
          const iconFrames = await framesOf(P.icon);
          eq(`UI-BRD-92 ${label}: the element has the same pair for its one state`, JSON.stringify(['before icon--default', 'after icon--default']), JSON.stringify(await Promise.all(iconFrames.map(frameText))));
          const lostFrames = await framesOf(P.lost);
          eq(`UI-BRD-93 ${label}: a screen that is new has no before frame, only its after frame`, JSON.stringify(['after lost--default']), JSON.stringify(await Promise.all(lostFrames.map(frameText))));
          const lostText = await sectionOf(P.lost).innerText();
          check(`UI-BRD-93 ${label}: and the visible line in place of it`, lostText.includes(NOT_IN_BEFORE), lostText);
          const mainText = await sectionOf(P.main).innerText();
          eq(`UI-BRD-93 ${label}: the new state of a layout has the line and its other state has a frame`, JSON.stringify([1, 3]), JSON.stringify([mainText.split(NOT_IN_BEFORE).length - 1, (await framesOf(P.main)).length]));
          const top = await page.evaluate(() => document.querySelector('main').innerText);
          eq(`UI-BRD-97 ${label}: the page names the commit of the before build once, at the top of the list`, JSON.stringify([1, true]), JSON.stringify([top.split('Before: default branch at abcdef01').length - 1, top.indexOf('Before: default branch at abcdef01') < top.indexOf(P.main)]));
        } else {
          const text = await page.evaluate(() => document.querySelector('main').innerText);
          eq(`UI-BRD-93 ${label}: every one of the 7 states shows the line with the reason`, 7, text.split('Before: not available (no build yet)').length - 1);
          eq(`UI-BRD-93 ${label}: the after frames are in place and render the build of the merge request`, JSON.stringify(['after home--default', 'after home--empty']), JSON.stringify(await Promise.all(homeFrames.map(frameText))));
        }

        // UI-BRD-96: the width switch of an entity sets the width of all its frames together, before and after
        const before = await widthsOf(P.home);
        eq(`UI-BRD-96 ${label}: the frames of a screen open at its viewport width`, JSON.stringify(before.map(() => PAGE_WIDTH)), JSON.stringify(before));
        await sectionOf(P.home).locator('[data-board-width="390"]').click();
        eq(`UI-BRD-96 ${label}: choosing 390 on a screen sets the width of every frame of it, the before and the after ones alike`, JSON.stringify(before.map(() => 390)), JSON.stringify(await widthsOf(P.home)));
        eq(`UI-BRD-96 ${label}: and presses its button alone`, JSON.stringify(['false', 'true', 'false']), JSON.stringify(await sectionOf(P.home).locator('[data-board-width]').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-pressed')))));
        eq(`UI-BRD-96 ${label}: and changes no other entity: the other screen keeps its width`, JSON.stringify((await widthsOf(P.settings)).map(() => PAGE_WIDTH)), JSON.stringify(await widthsOf(P.settings)));
        await sectionOf(P.lost).locator('[data-board-width="1280"]').click();
        eq(`UI-BRD-96 UI-BRD-93 ${label}: a state with the line instead of a before frame keeps it, and its after frame takes the width`, JSON.stringify([1280]), JSON.stringify(await widthsOf(P.lost)));
        if (hasBefore) check(`UI-BRD-96 UI-BRD-93 ${label}: the line is still there after the width is chosen`, (await sectionOf(P.lost).innerText()).includes(NOT_IN_BEFORE));
        await sectionOf(P.icon).locator('[data-board-width="390"]').click();
        const iconWidths = await widthsOf(P.icon);
        check(`UI-BRD-96 UI-BRD-79 ${label}: an element takes the listed width too, on every frame`, iconWidths.every((x) => x === 390), JSON.stringify(iconWidths));
        await sectionOf(P.icon).locator('[data-board-width=""]').click();
        const back = await widthsOf(P.icon);
        check(`UI-BRD-96 UI-BRD-79 ${label}: "page width" gives the frames of an element back the width they had when the page opened`, back.every((x) => x !== 390), JSON.stringify(back));
        await context.close();
      }
    }
  } finally {
    await browser.close();
    for (const s of servers) await s.close();
  }
  finish('the changes page of the board opens as the index, lists the changed element and every screen and layout that uses it, shows each state as a before frame and an after frame that render their own Storybook builds, names a state with no before in place of its before frame, and sets the width of both frames of every state of an entity from its width switch, in a real browser');
}

main().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
