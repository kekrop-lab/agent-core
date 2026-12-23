// tests/lib/ui-web-a11y-settle-browser-cases.cjs — the settle wait of a screen with no setup of stack/ui-web (UI-WA-19, UI-WA-20, UI-WA-32, UI-WA-47, UI-WA-48).
// Run by tests/ui-web-a11y-settle-browser.test.sh. The shared helpers are tests/lib/ui-a11y-browser-harness.cjs.
//
// CI-only: without Playwright, its browser and @axe-core/playwright it prints a SKIP line and exits 0, unless the variable of
// the layer (UI_WEB_A11Y_REQUIRE_BROWSER / UI_RN_A11Y_REQUIRE_BROWSER, set by the CI job) is 1.

'use strict';

const { check, eq, tmp, put } = require('./ui-assert.cjs');
const { runBlockedCases, checkSettleBound, SETTLE_RUN_LIMIT_MS } = require('./ui-a11y-settle-blocked.cjs');
const { fs, path, WEB, command, SETTLE_PAGES, serveSettle, browserCases } = require('./ui-a11y-browser-harness.cjs');

const fx = WEB.fx;
const node = command(WEB);

// UI-WEB-578: screens with a lazy image far below the fold (a button with no name appears beside an image only when `onload` did not run,
// so a scan with no AXE line has waited for the image), and one whose lazy image is never answered.
const PIXEL = require('../../stack/ui/tooling/ui-png.cjs').encodeRgba(1, 1, Buffer.from([0, 255, 0, 255]));
const lazyPage = (src) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Lazy</title></head><body><h1>Lazy</h1>
<p><button id="b" type="button">Save</button></p><div style="height:20000px"></div><img alt="x" loading="lazy" src="${src}" width="20" height="20"></body></html>
`;
const LAZY = [
  { id: 'lazy-plain', src: 'lazy-plain.png' },
  { id: 'lazy-setup', src: 'lazy-setup.png', setup: 'e2e/ready.js' },
  { id: 'lazy-step', src: 'lazy-step.png', steps: [{ click: '#b' }] },
  { id: 'lazy-never', src: 'never-lazy.png', setup: 'e2e/ready.js', steps: [{ click: '#b' }] },
];

// The long tasks of chunked-long take 6 s of the 10 s a screen has to settle, so a loaded machine may end it as not settled. That is no
// failure here: what its case proves is that the screen is never scanned before the change, which would be an AXE line.
const LONG_UNSETTLED = 'SCREEN-FAILED - screen chunked-long settle';

async function cases() {
  const root = fx.project();
  put(root, 'skip.txt', 'ui-web-screenshots: skipped (no affected element)\n');
  // UI-WA-19 UI-WA-20 UI-WA-32: the settle wait of a state with no setup, through the real command. A screen whose labels arrive 1.5 s after the
  // load is scanned once they are there; one that never goes quiet within 10 s is SCREEN-FAILED settle (a named state too) and is
  // not scanned; the same page with a setup is scanned; a label broken for good on a settled page is still an AXE finding.
  const settleDir = tmp('ui-web-a11y-settle');
  for (const [n, html] of Object.entries(SETTLE_PAGES)) put(settleDir, n, html);
  put(root, 'e2e/ready.js', '// the application is ready: the setup is the declared readiness\n');
  for (const { id, src } of LAZY) {
    put(settleDir, `${id}.html`, lazyPage(src));
    if (!src.startsWith('never')) put(settleDir, src, PIXEL);
  }
  put(root, '.claude/ui-web.json', {
    screens: [
      { id: 'delayed', path: '/delayed.html' },
      { id: 'late', path: '/late.html' },
      { id: 'broken', path: '/broken.html' },
      { id: 'polled', path: '/polling.html?w=polled' },
      { id: 'polled-states', path: '/polling.html?w=live', states: [{ name: 'live' }] },
      { id: 'polled-setup', path: '/polling.html?w=setup', setup: 'e2e/ready.js' },
      { id: 'stalled-dom', path: '/stalled.html?w=stalled-dom' },
      { id: 'stalled-net', path: '/stalled.html?w=stalled-net' },
      { id: 'chunked-long', path: '/chunked.html?w=long' },
      { id: 'chunked-short', path: '/chunked.html?w=short' },
      { id: 'chunked-paused', path: '/chunked.html?w=paused' },
      ...LAZY.map(({ id, setup, steps }) => ({ id, path: `/${id}.html`, ...(setup ? { setup } : {}), ...(steps ? { steps } : {}) })),
    ],
  });
  const settleServer = await serveSettle(settleDir);
  try {
    const began = Date.now();
    const se = await node(['scan', '--root', root, '--elements', path.join(root, 'skip.txt'), '--out', path.join(root, 'out-settle')], { UI_WEB_APP_URL: settleServer.url }, SETTLE_RUN_LIMIT_MS);
    const took = Date.now() - began;
    eq('UI-WA-19 UI-WA-47 UI-WA-48 a screen that never settles and a broken label are findings (exit)', 1, se.status);
    eq('UI-WA-19 UI-WA-20 UI-WA-32 UI-WA-47 UI-WA-48 UI-WA-88 the labels that arrive late are waited for, a screen that never settles with no setup is SCREEN-FAILED settle (also for a named state, and for a page whose stalls are longer than the 300 ms, changing its DOM or only polling between them) and is not scanned, the same page with a setup is scanned, a broken label is AXE', [
      'AXE - screen broken button-name',
      'SCREEN-FAILED - screen polled settle',
      'SCREEN-FAILED - screen polled-states/live settle',
      'SCREEN-FAILED - screen stalled-dom settle',
      'SCREEN-FAILED - screen stalled-net settle',
    ].join('\n'), se.stdout.trim().split('\n').filter((l) => l !== LONG_UNSETTLED).map((l) => (l.startsWith('AXE ') ? l.split(' ').slice(0, 5).join(' ') : l)).join('\n'));
    check('UI-WA-19 UI-WA-47 UI-WA-48 a screen that did not settle has no raw axe result, one that settled or has a setup has', !fs.existsSync(path.join(root, 'out-settle/axe/screens/polled.json')) && !fs.existsSync(path.join(root, 'out-settle/axe/screens/polled-states/live.json')) && fs.existsSync(path.join(root, 'out-settle/axe/screens/delayed.json')) && fs.existsSync(path.join(root, 'out-settle/axe/screens/late.json')) && fs.existsSync(path.join(root, 'out-settle/axe/screens/polled-setup.json')));
    check('UI-WA-88 a page that is stalled again and again is not taken as quiet and has no raw axe result', !fs.existsSync(path.join(root, 'out-settle/axe/screens/stalled-dom.json')) && !fs.existsSync(path.join(root, 'out-settle/axe/screens/stalled-net.json')));
    check('UI-WA-88 a screen that renders in long tasks back to back and changes its DOM only after the last one is never scanned before that change: no AXE finding', !/AXE - screen chunked/.test(se.stdout), se.stdout);
    check('UI-WA-88 such a screen is scanned once the change is there', ['short', 'paused'].every((w) => fs.existsSync(path.join(root, `out-settle/axe/screens/chunked-${w}.json`))), se.stdout);
    eq('UI-WEB-578 every lazy image far below the fold was asked for, on a screen with no setup, with a setup and with a step, one never answered included', '', LAZY.filter(({ src }) => settleServer.marks[`get:/${src}`] === undefined).map(({ id }) => id).join(' '));
    check('UI-WEB-578 each of those screens is checked, no SCREEN-FAILED, also the one whose image never answers', LAZY.every(({ id }) => fs.existsSync(path.join(root, `out-settle/axe/screens/${id}.json`)) && !se.stdout.includes(`screen ${id}`)), se.stdout + se.stderr);
    checkSettleBound(check, se, took, settleServer.polls, ['polled', 'live']);
    // UI-WA-47 UI-WA-48: a page whose main thread is blocked for good (tests/lib/ui-a11y-settle-blocked.cjs).
    await runBlockedCases({ fs, path, check, eq, put, node, root, settleDir, configFile: '.claude/ui-web.json', envName: 'UI_WEB_APP_URL', url: settleServer.url, marks: settleServer.marks });
  } finally {
    await settleServer.close();
  }
}

browserCases(WEB, cases, 'a screen is scanned once it has settled, and one that never settles is SCREEN-FAILED settle within its bound');
