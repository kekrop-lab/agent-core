// tests/lib/ui-browser-zero-size-cases.cjs — the cases of tests/ui-browser-zero-size.test.sh (facts UI-WEB-570, UI-WEB-571): the capture of a
// root of zero size by stack/ui/tooling/ui-browser.cjs with a REAL Chromium. It also records what the capture did before the finding
// existed: the two calls of the library that shootRoot makes, on the same roots, end in an error.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright installs them). Without them it prints a SKIP line
// and exits 0, unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.
// Node core only apart from Playwright.

'use strict';

const path = require('path');
const { eq, check, finish, reached } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const browserLib = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const png = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-png.cjs'));

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// The outcome of a capture as a text: the size of the image, the finding, or `error`.
async function outcome(capture) {
  try {
    const r = await capture();
    if (r === null) return 'no root';
    if (r === browserLib.ZERO_SIZE_ROOT) return 'zero-size';
    const d = png.decode(r);
    return `${d.width}x${d.height}`;
  } catch (_) {
    return 'error';
  }
}

async function main() {
  const playwright = available('playwright');
  let browser = null;
  if (playwright !== null) {
    try { browser = await playwright.chromium.launch({ headless: true }); } catch (_) { /* no browser */ }
  }
  if (browser === null) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-WEB-570 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-browser zero-size case needs Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    reached();
    return;
  }

  try {
    const context = await browserLib.newContext(browser, { width: 200, height: 100 });
    const page = await context.newPage();
    // A zero-size element is never visible to the library, so the element screenshot waits for the whole timeout.
    page.setDefaultTimeout(3000);
    const root = (style) => `<!doctype html><style>body{margin:0}</style><div data-ds="DS-X" style="${style}"></div>`;
    const web = () => browserLib.shootRoot(page, 'DS-X', undefined, 8, { extent: true });
    const box = () => browserLib.shootRoot(page, 'DS-X');

    // The size follows from the clip of shootRoot: the box grown by the outset (8) on each side, clamped to the document (200x100, the
    // viewport). The root is moved off the edges so that nothing is clamped: x 20-8 to 40+8 is 36, y 20-8 to 20+8 is 16.
    await page.setContent(root('width:20px;height:0;position:relative;left:20px;top:20px'));
    eq('UI-WEB-571 the web capture of an in-flow root of height 0 is an image, as before', '36x16', await outcome(web));
    eq('UI-WEB-570 before the finding the element screenshot of that root was an error', 'error', await outcome(async () => (await page.$('[data-ds]')).screenshot({ type: 'png' })));
    eq('UI-WEB-570 UI-WEB-571 the box capture (React Native) of a root of height 0 is the finding', 'zero-size', await outcome(box));

    await page.setContent(root('width:0;height:0;position:absolute;left:-500px'));
    eq('UI-WEB-570 before the finding the empty clip of the web capture was an error', 'error', await outcome(() => page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 0, height: 8 } })));
    eq('UI-WEB-570 a root of zero size whose region is empty is the finding', 'zero-size', await outcome(web));

    await page.setContent(root('width:20px;height:20px;position:absolute;left:-500px'));
    eq('UI-WEB-570 a root with a size that cannot be captured stays an error', 'error', await outcome(web));

    await page.setContent(root('display:none'));
    eq('UI-WEB-570 the box capture of a root that is not rendered has no box: the finding', 'zero-size', await outcome(box));
    // Under the limit of a call, as `compare` of React Native has it: the finding, well before the limit, and no frozen page.
    const limited = browserLib.limitPage(await context.newPage(), 30000);
    await limited.setContent(root('width:20px;height:0'));
    eq('UI-WEB-570 UI-LAY-18 under the limit of a call a root of zero size is the finding', 'zero-size', await outcome(() => browserLib.shootRoot(limited, 'DS-X')));
    eq('UI-LAY-18 a page with a root of zero size has not frozen', false, browserLib.hasFrozen(limited));
    check('UI-WEB-570 no root at all is still no root', (await outcome(() => browserLib.shootRoot(page, 'DS-NONE'))) === 'no root');
  } finally {
    await browser.close();
  }

  finish('the capture of a root of zero size with a real Chromium: an image where there is one, else the zero-size finding in place of the error of the library');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
