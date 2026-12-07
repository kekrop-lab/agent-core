// tests/lib/ui-web-combination-browser-cases.cjs — the cases of tests/ui-web-combination-browser.test.sh (Task #1260; facts UI-WEB-267 to
// UI-WEB-269, UI-WEB-274): the page that the screenshot job composes for a combination of states (tooling/ui-web-combination.cjs) rendered by the REAL
// renderer of stack/ui-web with a REAL Chromium. The composed page is written to a scratch folder, so its stylesheet is found only through the
// `<base>` the composer adds: a rendering with both states applied shows that the stylesheet loaded and that the composition holds the own
// change of each state.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright installs them). Without them it prints a SKIP line and exits 0,
// unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.
// Node core only apart from Playwright.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { check, eq, finish, reached } = require('./ui-assert.cjs');
const { TOG, world } = require('./combination-world.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const png = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const linkage = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));
const renderer = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));
const { createComposer } = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-combination.cjs'));

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// The body is flush with the page, the paragraph before the root is 20 px high and the root has a 20 px margin: the root box starts at
// (20, 40) and its shot, grown by the 8 px outset, starts at (12, 32), so the corner of the box is the pixel (8, 8) of the shot.
const CSS = `body { margin: 0; }
p { margin: 0; height: 20px; }
.tog { margin: 20px; width: 40px; height: 20px; background: rgb(255, 0, 0); }
.tog-secondary { background: rgb(0, 255, 0); }
.tog-label { display: block; width: 10px; height: 10px; background: rgb(255, 255, 255); }
.tog-label[title="p"] { background: rgb(0, 0, 255); }
`;

async function main() {
  const playwright = available('playwright');
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-WEB-269 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-web-combination cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    // A skip is a deliberate end without the summary: lift the guard.
    reached();
    return;
  }

  const root = world({ css: CSS });
  const palette = linkage.readPalette(root).elements;
  const compose = createComposer(root, palette);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-combination-browser-'));
  const r = await renderer.create({ viewport: { width: 200, height: 100 }, storybookDir: path.join(root, 'storybook-static') });
  const px = (buf, x, y) => { const d = png.decode(buf); const ch = d.colorType === 6 ? 4 : 3; return Array.from(d.rows[y].subarray(x * ch, x * ch + 3)).join(','); };
  try {
    const composed = compose('DS-TOG', ['secondary', 'pressed']);
    check('UI-WEB-269 UI-WEB-274 the combination secondary and pressed is composed', composed.html !== undefined, JSON.stringify(composed));
    const page = path.join(scratch, 'combination.html');
    fs.writeFileSync(page, composed.html);
    const shot = await r.sample(page, 'DS-TOG');
    eq('UI-WEB-269 UI-WEB-274 UI-WEB-27 the composed page is rendered like a sample: the box plus 8 px on every side', '56x36', `${png.decode(shot).width}x${png.decode(shot).height}`);
    eq('UI-WEB-269 UI-WEB-274 the stylesheet of the sample page is found from the scratch folder: the root of `secondary` is green', '0,255,0', px(shot, 30, 20));
    eq('UI-WEB-269 UI-WEB-274 the own change of `pressed` is in the composition: the label is blue, not white', '0,0,255', px(shot, 10, 10));

    // The same page as the sample of each state alone: a state alone shows only its own change, the combination both.
    const secondary = await r.sample(path.join(root, ...`${TOG}/design/samples/secondary.html`.split('/')), 'DS-TOG');
    eq('UI-WEB-269 UI-WEB-274 the sample of `secondary` alone: green root, white label', '0,255,0 255,255,255', `${px(secondary, 30, 20)} ${px(secondary, 10, 10)}`);
    const pressed = await r.sample(path.join(root, ...`${TOG}/design/samples/pressed.html`.split('/')), 'DS-TOG');
    eq('UI-WEB-269 UI-WEB-274 the sample of `pressed` alone: red root, blue label', '255,0,0 0,0,255', `${px(pressed, 30, 20)} ${px(pressed, 10, 10)}`);
  } finally {
    await r.close();
    fs.rmSync(scratch, { recursive: true, force: true });
  }

  finish('the page composed for a combination of states is rendered by the real renderer in a real Chromium with its stylesheet found through the base, and shows the own change of each state');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
