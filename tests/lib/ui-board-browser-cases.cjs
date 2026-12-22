// tests/lib/ui-board-browser-cases.cjs — the cases of tests/ui-board-browser.test.sh (facts UI-BRD-7, UI-BRD-32, UI-BRD-33, UI-BRD-35): the page
// script of the board in a REAL Chromium, on a board that stack/ui/tooling/ui-board.cjs builds from the fixture project of the board
// tests plus a long list of further base elements, so that the tree is longer than the window.
//   - the tree keeps its scroll offset when an entry is opened, entry after entry, and starts at the top when no offset is kept
//   - the tree stays in view while the page scrolls
//   - choosing a state shows that state alone and does not scroll the page
//   - the width switch sets the width of the frame, keeps the selected state, and the chosen width stays across states
//   - a frame is as high as its content, to the pixel, with no scrollbar of its own, from the report of its page (UI-BRD-35)
// Every case runs on the board served over http and opened from file://: from file:// a frame has an opaque origin, so the height can
// only come by message, which is what the reporter does; the driver reads the content height from inside the frame.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright has them). Without them it prints a SKIP line and exits 0,
// unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.

'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-board-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const BOARD = path.join(stackDir(), 'ui', 'tooling', 'ui-board.cjs');
const browserLib = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const P = Object.fromEntries(Object.entries(fx.ENT).map(([k, e]) => [k, e.dir]));

// A window short enough that the tree and the page both need scrolling.
const WINDOW = { width: 1280, height: 300 };

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// The fixture project and thirty further base elements (copies of one entity under other names), so the tree is long.
function project() {
  const root = tmp('ui-board-browser');
  fx.build(root, 'web');
  const src = path.join(root, ...P.toggle.split('/'));
  for (let i = 0; i < 30; i++) {
    const name = `extra${String(i).padStart(2, '0')}`;
    const dest = path.join(root, 'src', 'ui', 'base', 'extras', name);
    fs.cpSync(src, dest, { recursive: true });
    fs.renameSync(path.join(dest, 'design', 'toggle.json'), path.join(dest, 'design', `${name}.json`));
    const doc = JSON.parse(fs.readFileSync(path.join(dest, 'design', `${name}.json`), 'utf8'));
    doc.id = `DS-${name.toUpperCase()}`;
    doc.states = doc.states.map((s) => ({ name: s.name, sample: `src/ui/base/extras/${name}/design/samples/${s.name}.html` }));
    doc.styles = [`src/ui/base/extras/${name}/design/toggle.css`];
    fs.writeFileSync(path.join(dest, 'design', `${name}.json`), JSON.stringify(doc));
    fs.renameSync(path.join(dest, 'toggle.component.ts'), path.join(dest, `${name}.component.ts`));
    fs.writeFileSync(path.join(dest, `${name}.component.ts`), `import { Component } from '@angular/core';\n\n@Component({\n  selector: 'ds-${name}',\n  template: \`<div></div>\`,\n})\nexport class ${name[0].toUpperCase()}${name.slice(1)}Component {}\n`);
  }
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
      process.stderr.write('FAIL [UI-BRD-32 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-board browser cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    return;
  }

  const root = project();
  // a sample taller than the default height of a frame, with a content height known to the pixel
  put(root, `${P.button}/design/samples/default.html`, '<!DOCTYPE html>\n<html>\n<body style="margin:0"><div style="height:900px">tall</div></body>\n</html>\n');
  const built = run(BOARD, ['--root', root, 'build'], { cwd: root });
  eq('UI-BRD-1 the board of the long project is built (exit)', 0, built.status);
  const out = path.join(root, 'ui-board');
  const server = await browserLib.serveStatic(out);
  const browser = await browserLib.launch();
  try {
    const scenes = [
      ['served over http', (rel) => `${server.url}/${rel}`],
      ['opened from file://', (rel) => pathToFileURL(path.join(out, ...rel.split('/'))).href],
    ];
    for (const [where, url] of scenes) {
      const context = await browserLib.newContext(browser, WINDOW);
      const page = await context.newPage();
      const navOffset = () => page.evaluate(() => document.querySelector('nav').scrollTop);
      const open = async (rel) => { await page.goto(url(rel)); await page.waitForSelector('nav'); };

      // UI-BRD-32: no kept offset starts the tree at the top; the offset survives opening entry after entry
      await open('index.html');
      eq(`UI-BRD-32 ${where}: a page opened with no kept offset starts the tree at the top`, 0, await navOffset());
      const reach = await page.evaluate(() => { const n = document.querySelector('nav'); return n.scrollHeight - n.clientHeight; });
      check(`UI-BRD-32 ${where}: the tree is longer than the window`, reach > 150, String(reach));
      await page.evaluate(() => { document.querySelector('nav').scrollTop = 120; });
      eq(`UI-BRD-32 ${where}: the tree was scrolled`, 120, await navOffset());
      const links = (await page.$$('nav a[href]'));
      for (const n of [2, 3, 4]) {
        // A DOM click: the click of the driver would scroll the link into view first, which moves the tree itself.
        await Promise.all([page.waitForNavigation(), page.evaluate((i) => document.querySelectorAll('nav a[href]')[i].click(), n)]);
        // The page puts the kept offset back from its own script; under CI load the read can come before that, so wait for the
        // restore (bounded). A timeout is swallowed on purpose: the assertion below then reports the offset the tree really has,
        // so a page that never restores still fails the case, exactly as before.
        await page.waitForFunction((want) => document.querySelector('nav').scrollTop === want, 120, { timeout: 5000 }).catch(() => {});
        eq(`UI-BRD-32 ${where}: after opening the entry ${n + 1} of the tree it stands at the offset it had`, 120, await navOffset());
      }
      check(`UI-BRD-32 ${where}: the tree has entries to open`, links.length > 5);

      // UI-BRD-6: the tree stays in view while the page scrolls
      await open(`entities/${P.home}.html`);
      await page.evaluate(() => window.scrollTo(0, 150));
      const scrolled = await page.evaluate(() => ({ y: window.scrollY, top: document.querySelector('nav').getBoundingClientRect().top }));
      check(`UI-BRD-6 ${where}: the page scrolled`, scrolled.y > 0, String(scrolled.y));
      eq(`UI-BRD-6 ${where}: the tree stays at the top of the window`, 0, scrolled.top);

      // UI-BRD-7: choosing a state shows that state alone and does not scroll the page
      const shown = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-state-panel]')).map((p) => !p.hidden));
      const pressed = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-state-button]')).map((b) => b.getAttribute('aria-pressed')));
      eq(`UI-BRD-7 ${where}: the first state is shown alone when the page opens`, JSON.stringify([true, false]), JSON.stringify(await shown()));
      await page.evaluate(() => window.scrollTo(0, 40));
      const before = await page.evaluate(() => window.scrollY);
      await page.click('[data-state-button]:nth-of-type(2)');
      eq(`UI-BRD-7 ${where}: choosing the second state shows it alone`, JSON.stringify([false, true]), JSON.stringify(await shown()));
      eq(`UI-BRD-7 ${where}: the second button is the pressed one`, JSON.stringify(['false', 'true']), JSON.stringify(await pressed()));
      eq(`UI-BRD-7 ${where}: choosing a state does not scroll the page`, before, await page.evaluate(() => window.scrollY));
      check(`UI-BRD-7 ${where}: the page was scrolled when it was checked`, before > 0, String(before));

      // UI-BRD-33: the width switch sets the width of the frame in place, keeps the state, and the chosen width stays
      const frameWidth = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-state-panel]')).find((p) => !p.hidden).querySelector('iframe').getBoundingClientRect().width);
      eq(`UI-BRD-33 ${where}: a web screen opens at the web width`, 1280, await frameWidth());
      await page.click('[data-width-button][data-platform="rn"]');
      eq(`UI-BRD-33 ${where}: the switch sets the narrow width`, 390, await frameWidth());
      eq(`UI-BRD-33 ${where}: the switch keeps the selected state`, JSON.stringify([false, true]), JSON.stringify(await shown()));
      await page.click('[data-state-button]:nth-of-type(1)');
      eq(`UI-BRD-33 ${where}: the chosen width stays when another state is chosen`, 390, await frameWidth());
      await page.click('[data-width-button][data-platform="web"]');
      eq(`UI-BRD-33 ${where}: the switch back sets the web width`, 1280, await frameWidth());

      // UI-BRD-7, UI-BRD-35: a frame takes the height of its content and has no scrollbar of its own, over http and from file:// alike.
      // The page of the board cannot read a frame of an other origin; the driver can, so the content is read from inside the frame.
      const settled = async (select, want) => {
        let last = null;
        for (let i = 0; i < 50; i++) {
          const el = await page.$(select);
          const frame = await el.contentFrame();
          const view = await frame.evaluate(() => { const d = document.documentElement; return { content: Math.max(d.scrollHeight, Math.ceil(d.getBoundingClientRect().height)), client: d.clientHeight, scroll: d.scrollHeight }; });
          const own = await el.evaluate((e) => ({ height: e.getBoundingClientRect().height, scrolling: e.getAttribute('scrolling') }));
          last = { frame: own.height, content: view.content, noScroll: view.scroll <= view.client, scrolling: own.scrolling };
          // a frame that reported has its scrollbar off; one that has not yet is still at the default height
          if (view.scroll <= view.client && own.scrolling === 'no' && (want === null ? own.height === view.content : own.height === want)) break;
          await page.waitForTimeout(100);
        }
        return last;
      };
      await open(`entities/${P.button}.html`);
      const tall = await settled('main iframe', 900);
      eq(`UI-BRD-35 ${where}: a sample taller than the default frame takes its content height`, 900, tall.frame);
      check(`UI-BRD-7 ${where}: and has nothing to scroll in the frame`, tall.noScroll && tall.scrolling === 'no', JSON.stringify(tall));
      await open(`entities/${P.toggle}.html`);
      const short = await settled('main iframe', null);
      check(`UI-BRD-35 ${where}: a short sample shrinks to its content, below the default height, to the pixel`, short.frame === short.content && short.frame < 300 && short.noScroll, JSON.stringify(short));
      // the screen in its layout: the composed page is sized from its screen frame and reports its own height
      await open(`entities/${P.home}.html`);
      const composed = await settled('main iframe', null);
      check(`UI-BRD-35 ${where}: a composed page is as high as its content, with no scrollbar`, composed.frame === composed.content && composed.noScroll && composed.frame !== 360, JSON.stringify(composed));
      const inner = await (await (await page.$('main iframe')).contentFrame()).childFrames()[0].frameElement();
      const innerHeight = await inner.evaluate((e) => e.getBoundingClientRect().height);
      const innerContent = await (await inner.contentFrame()).evaluate(() => Math.ceil(document.documentElement.getBoundingClientRect().height));
      eq(`UI-BRD-35 ${where}: the frame of the screen in the composed page is sized from the screen's own report`, innerContent, innerHeight);
      // a width switch changes the width in place, and the frame is as high as its content at the new width
      await page.click('[data-width-button][data-platform="rn"]');
      const narrow = await settled('main iframe', null);
      check(`UI-BRD-35 ${where}: after the width switch the frame is as high as its content at the new width`, narrow.frame === narrow.content && narrow.noScroll, JSON.stringify(narrow));

      await context.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  finish('the page script of the board keeps the tree offset, switches states and widths without scrolling the page, and sizes the frames, in a real browser');
}

main().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
