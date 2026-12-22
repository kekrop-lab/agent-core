// tests/lib/ui-board-offset-race-cases.cjs — the cases of the race of fact UI-BRD-32 (Task #1234), run by tests/ui-board-browser.test.sh
// after tests/lib/ui-board-browser-cases.cjs: the page script of the board in a REAL Chromium, on the long board of that file (the
// fixture project plus thirty further base elements). The scroll event of the tree comes at the next frame; a page left before it
// stored no offset and the next page started at the top (expected 120, got 0). Over http and from file://.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright has them). Without them it prints a SKIP line and exits 0,
// unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.

'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { eq, tmp, run, finish } = require('./ui-assert.cjs');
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
    process.stdout.write('SKIP: ui-board offset race cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    return;
  }

  const root = project();
  const built = run(BOARD, ['--root', root, 'build'], { cwd: root });
  eq('UI-BRD-32 the board of the long project is built (exit)', 0, built.status);
  const out = path.join(root, 'ui-board');
  const server = await browserLib.serveStatic(out);
  const browser = await browserLib.launch();
  try {
    const scenes = [
      ['served over http', (rel) => `${server.url}/${rel}`],
      ['opened from file://', (rel) => pathToFileURL(path.join(out, ...rel.split('/'))).href],
    ];
    for (const [where, url] of scenes) {
      // UI-BRD-32: an entry opened before the scroll event of the tree was delivered still gets the offset. The event of a scroll
      // comes at the next frame; on a loaded runner a click can leave the page first, and the offset the tree stood at was never
      // stored (the next page then starts at the top: expected 120, got 0). The window swallows the event before the page sees it,
      // which is that race made deterministic: the page is left with its tree scrolled and no scroll event delivered.
      const fresh = await browserLib.newContext(browser, WINDOW);
      const quick = await fresh.newPage();
      await quick.addInitScript(() => {
        window.addEventListener('scroll', (e) => { if (e.target && e.target.nodeName === 'NAV') e.stopImmediatePropagation(); }, true);
      });
      await quick.goto(url('index.html'));
      await quick.waitForSelector('nav');
      await quick.evaluate(() => { document.querySelector('nav').scrollTop = 120; });
      await Promise.all([quick.waitForNavigation(), quick.evaluate(() => document.querySelectorAll('nav a[href]')[3].click())]);
      await quick.waitForFunction((want) => document.querySelector('nav').scrollTop === want, 120, { timeout: 5000 }).catch(() => {});
      eq(`UI-BRD-32 ${where}: an entry opened before the scroll event of the tree was delivered stands at the offset the tree had`, 120, await quick.evaluate(() => document.querySelector('nav').scrollTop));
      await fresh.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  finish('an entry opened before the scroll event of the tree was delivered stands at the offset the tree had, in a real browser');
}

main().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
