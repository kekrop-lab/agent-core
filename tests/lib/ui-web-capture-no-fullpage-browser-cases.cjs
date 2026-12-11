// tests/lib/ui-web-capture-no-fullpage-browser-cases.cjs — the cases of tests/ui-web-capture-no-fullpage-browser.test.sh (fact UI-WEB-28):
// the REAL renderer of stack/ui-web and the REAL `ui-web-shot.cjs`, with a real Chromium, on a page whose popover is anchor-positioned
// with `position-try-fallbacks`. The popover belongs on the right of its anchor; at a 1x1 window it takes the fallback (left). A capture
// that passes through a 1x1 window may leave it there, and the same source then gives different images. tests/lib/ui-web-fullpage-roundtrip.cjs
// makes any `fullPage` capture take that round trip deterministically; the PNG that comes back is then read: the red popover must be on the
// right of the blue anchor. The page is taller than the window, so the capture has to cover more than the window shows.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright installs them). Without them it prints a SKIP line
// and exits 0, unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.
// Node core only apart from Playwright.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { eq, check, tmp, put, finish, reached } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const png = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const renderer = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));
const roundTrip = require('./ui-web-fullpage-roundtrip.cjs');

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// The anchor is blue, the popover red. The popover is placed to the right of the anchor and falls back to the left. Nothing else is
// painted, and the page is 700 px high so it is taller than the 300 px window.
const PAGE_STYLE = `body { margin: 0; height: 700px; background: #fff; }
#anchor { position: absolute; left: 140px; top: 100px; width: 50px; height: 30px; background: rgb(0,0,255); anchor-name: --pop-anchor; }
#popover { position: absolute; position-anchor: --pop-anchor; position-area: right; position-try-fallbacks: flip-inline; width: 60px; height: 30px; margin: 0; background: rgb(255,0,0); }`;
const PAGE_BODY = '<div id="anchor"></div><div id="popover"></div>';

// 'right' when the red popover lies to the right of the blue anchor in the image, 'left' when to the left, else a description.
function side(buf) {
  const d = png.decode(buf);
  const ch = d.colorType === 6 ? 4 : 3;
  const sum = { red: [0, 0], blue: [0, 0] };
  for (let y = 0; y < d.height; y++) {
    const row = d.rows[y];
    for (let x = 0; x < d.width; x++) {
      const r = row[x * ch]; const g = row[x * ch + 1]; const b = row[x * ch + 2];
      const key = r === 255 && g === 0 && b === 0 ? 'red' : r === 0 && g === 0 && b === 255 ? 'blue' : null;
      if (key !== null) { sum[key][0] += x; sum[key][1]++; }
    }
  }
  if (sum.red[1] === 0 || sum.blue[1] === 0) return `missing (red ${sum.red[1]} px, blue ${sum.blue[1]} px)`;
  const red = sum.red[0] / sum.red[1];
  const blue = sum.blue[0] / sum.blue[1];
  return red > blue ? 'right' : 'left';
}

async function main() {
  const playwright = available('playwright');
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-WEB-28 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-web no-fullPage capture cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    // A skip is a deliberate end without the summary: lift the guard.
    reached();
    return;
  }

  const root = tmp('ui-web-no-fullpage');
  const samplePage = path.join(root, 'sample.html');
  put(root, 'sample.html', `<!doctype html><html><head><meta charset="utf-8"><style>${PAGE_STYLE}</style></head><body><div data-ds="DS-POP@1" style="height:260px">${PAGE_BODY}</div></body></html>\n`);
  // The same page 900 px wide in a 400 px window: horizontal overflow that a full-page capture covered.
  put(root, 'wide.html', `<!doctype html><html><head><meta charset="utf-8"><style>${PAGE_STYLE} body { width: 900px; }</style></head><body>${PAGE_BODY}</body></html>\n`);
  // A root that changes once the window has grown to the clip first measured (a size query that only matches in the grown window): its
  // box is measured again there, and the shot covers that box, not the stale one. The first measure is 410 px wide (window 400) or 350 px
  // high (window 300); in the grown window the root is 520 wide or 500 high, so the window has to grow a second time.
  put(root, 'grows-wide.html', `<!doctype html><html><head><meta charset="utf-8"><style>body { margin: 0; } #r { width: 410px; height: 40px; background: rgb(0,128,0); }
@media (min-width: 405px) { #r { width: 520px; } }</style></head><body><div id="r" data-ds="DS-GROW@1"></div></body></html>\n`);
  put(root, 'grows-high.html', `<!doctype html><html><head><meta charset="utf-8"><style>body { margin: 0; } #r { width: 40px; height: 350px; background: rgb(0,128,0); }
@media (min-height: 340px) { #r { height: 500px; } }</style></head><body><div id="r" data-ds="DS-GROW@1"></div></body></html>\n`);
  const sb = path.join(root, 'storybook-static');
  put(sb, 'iframe.html', `<!doctype html><html><head><meta charset="utf-8"><style>${PAGE_STYLE}</style><script>if (/wide/.test(location.search)) document.documentElement.style.setProperty('--w', '900px');</script><style>body { width: var(--w, auto); }</style></head><body class="sb-show-main"
  data-ui-web-screen="SCR-POP" data-ui-web-state="default"><div id="storybook-root">${PAGE_BODY}</div></body></html>\n`);

  // The default renderer: a sample (the clip of an element) and a screen story (the whole page), both in one armed browser.
  const armed = roundTrip.arm(playwright);
  const r = await renderer.create({ viewport: { width: 400, height: 300 }, storybookDir: sb });
  try {
    const sample = await r.sample(samplePage, 'DS-POP');
    check('UI-WEB-28 the sample of an element is captured', sample !== null);
    eq('UI-WEB-28 the popover of a sample is captured on the primary side of its anchor, whatever the window did before', 'right', sample === null ? 'no image' : side(sample));
    const growsWide = await r.sample(path.join(root, 'grows-wide.html'), 'DS-GROW');
    eq('UI-WEB-28 a root that grows wider once the window grew is shot at its re-measured width', 520, growsWide === null ? null : png.decode(growsWide).width);
    const growsHigh = await r.sample(path.join(root, 'grows-high.html'), 'DS-GROW');
    eq('UI-WEB-28 a root that grows higher once the window grew is shot at its re-measured height', 500, growsHigh === null ? null : png.decode(growsHigh).height);
    const screen = await r.screenStory('pop--default', 400);
    check('UI-WEB-28 the screen story is captured', screen.png !== null);
    eq('UI-WEB-28 the popover of a screen story is captured on the primary side of its anchor, whatever the window did before', 'right', screen.png === null ? 'no image' : side(screen.png));
    const wide = await r.screenStory('pop--wide', 400);
    eq('UI-WEB-28 a screen story wider than the window is captured at its full scroll width', 900, wide.png === null ? null : png.decode(wide.png).width);
    if (screen.png !== null) eq('UI-WEB-28 the screen story image covers the whole page, 700 px high', 700, png.decode(screen.png).height);
  } finally {
    await r.close();
  }
  eq('UI-WEB-28 the renderer takes no full-page capture, which is the capture that passes through a 1x1 window', 0, armed.roundTrips());

  // The Designer's own render, a separate process that launches its own browser: armed through a preload.
  const out = path.join(root, 'out');
  const shot = cp.spawnSync(process.execPath, ['-r', path.join(__dirname, 'ui-web-fullpage-roundtrip.cjs'), path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-shot.cjs'),
    samplePage, '--out', out, '--root', root, '--viewport', '400x300'], { encoding: 'utf8', env: { ...process.env, UI_WEB_ROUNDTRIP_PRELOAD: '1' } });
  eq('UI-WEB-28 ui-web-shot renders the page (exit)', 0, shot.status);
  const target = path.join(out, 'sample.png');
  check('UI-WEB-28 ui-web-shot writes its PNG', fs.existsSync(target), shot.stderr);
  if (fs.existsSync(target)) {
    const buf = fs.readFileSync(target);
    eq('UI-WEB-28 the popover of the Designer render is on the primary side of its anchor, whatever the window did before', 'right', side(buf));
    eq('UI-WEB-28 the Designer render covers the whole page, 700 px high', 700, png.decode(buf).height);
  }

  const wideOut = path.join(root, 'wide-out');
  const wideShot = cp.spawnSync(process.execPath, [path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-shot.cjs'), path.join(root, 'wide.html'), '--out', wideOut, '--root', root, '--viewport', '400x300'], { encoding: 'utf8' });
  eq('UI-WEB-28 ui-web-shot renders a page wider than the window (exit)', 0, wideShot.status);
  if (fs.existsSync(path.join(wideOut, 'wide.png'))) eq('UI-WEB-28 ui-web-shot covers a page wider than the window at its full scroll width', 900, png.decode(fs.readFileSync(path.join(wideOut, 'wide.png'))).width);
  else check('UI-WEB-28 ui-web-shot writes the wide page PNG', false, wideShot.stderr);

  finish('the web screenshot renderer and ui-web-shot capture a page without a full-page capture, so an anchor-positioned popover with fallbacks is on its primary side in the image and the whole page is covered');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
