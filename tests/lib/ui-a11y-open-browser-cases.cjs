// tests/lib/ui-a11y-open-browser-cases.cjs — a story and a screen that do not open in time, in a real browser (facts UI-LAY-15,
// UI-LAY-16, UI-WA-111, UI-WA-112): the application server holds the first answer of one, and every answer of another. The
// limits of the navigation and of the marker wait are passed to the driver, so the command line, which has no option for
// them, is not what runs here. Run by tests/ui-a11y-open-browser.test.sh. The shared helpers are tests/lib/ui-a11y-browser-harness.cjs.
//
// CI-only: without Playwright, its browser and @axe-core/playwright it prints a SKIP line and exits 0, unless the variable of
// the layer (UI_WEB_A11Y_REQUIRE_BROWSER, set by the CI job) is 1.

'use strict';

const http = require('http');
const { eq, put } = require('./ui-assert.cjs');
const { path, WEB, page, project, browserCases } = require('./ui-a11y-browser-harness.cjs');

const repo = WEB.fx.repo;
const gate = require(path.join(repo, 'stack', 'ui-web', 'tooling', 'ui-web-a11y.cjs'));
const core = require(path.join(repo, 'stack', 'ui', 'tooling', 'ui-a11y-core.cjs'));

const PROFILE = { name: 'ui-web-a11y', rootAttr: 'data-ds', storyAttrs: { ds: 'data-ui-web-ds', state: 'data-ui-web-state' } };
// Far above what a local page takes; a healthy page that is slower once is opened again, with the same result.
const LIMIT_MS = 10000;

// `<name>-late` is held the first time it is asked for, `<name>-never` every time; the others are answered at once.
function application() {
  const asked = {};
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const marker = url.pathname === '/marker';
    const name = marker ? url.searchParams.get('id') : url.pathname.slice(1);
    asked[name] = (asked[name] || 0) + 1;
    if (name.endsWith('-never') || (name.endsWith('-late') && asked[name] === 1)) return;
    res.writeHead(200, { 'Content-Type': marker ? 'text/plain' : 'text/html', 'Access-Control-Allow-Origin': '*' });
    res.end(marker ? 'shown' : page('Screen', '<h1>Screen</h1><p><button type="button">Save</button></p>'));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    asked,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => { server.close(() => done()); server.closeAllConnections(); }),
  })));
}

// Storybook marks the body once the application says so.
const iframe = (app, stories) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sb</title></head><body>
<div id="storybook-root"></div>
<script>
var S = ${JSON.stringify(stories)};
var id = new URLSearchParams(location.search).get('id');
fetch(${JSON.stringify(app)} + '/marker?id=' + S[id].marker).then(function () {
  document.getElementById('storybook-root').innerHTML = '<div data-ds="' + S[id].ds + '@1"><button type="button">Go</button></div>';
  document.body.setAttribute('data-ui-web-ds', S[id].ds);
  document.body.setAttribute('data-ui-web-state', S[id].state);
  document.body.className = 'sb-show-main';
});
</script></body></html>
`;

async function scan(markers, screens) {
  const app = await application();
  const stories = {
    'btn--default': { ds: 'DS-BTN', state: 'default', marker: markers[0] },
    'btn--hover': { ds: 'DS-BTN', state: 'hover', marker: markers[1] },
    'card--default': { ds: 'DS-CARD', state: 'default', marker: markers[2] },
  };
  const { root, sb } = project(WEB, stories);
  put(sb, 'iframe.html', iframe(app.url, stories));
  put(root, '.claude/ui-web.json', { viewport: '640x480', screens: screens.map((id) => ({ id, path: `/${id}` })) });
  put(root, 'elements.txt', 'DS-BTN\nDS-CARD\n');
  const lines = [];
  const write = process.stderr.write.bind(process.stderr);
  const before = process.env.UI_WEB_APP_URL;
  process.env.UI_WEB_APP_URL = app.url;
  process.stderr.write = (text) => { lines.push(...String(text).split('\n').filter(Boolean)); return true; };
  try {
    const result = await gate.runScan({ root, elements: path.join(root, 'elements.txt'), out: path.join(root, 'out'), storybook: sb, routes: null, release: false, screenIds: null, workers: 4 },
      (options) => core.createDriver(PROFILE, Object.assign({ navigationTimeoutMs: LIMIT_MS, markerTimeoutMs: LIMIT_MS }, options)));
    return { findings: result.lines.join('\n'), status: gate.renderScan(result).status, stderr: lines.join('\n'), asked: app.asked };
  } finally {
    process.stderr.write = write;
    if (before === undefined) delete process.env.UI_WEB_APP_URL; else process.env.UI_WEB_APP_URL = before;
    await app.close();
  }
}

browserCases(WEB, async () => {
  const late = await scan(['one', 'two-late', 'three'], ['home-late']);
  eq('UI-LAY-15 a story and a screen that answer late once are clean', '0|', `${late.status}|${late.findings}`);
  eq('UI-WA-112 the lines of the second attempt, in the serial order', 'ui-web-a11y: story btn--hover opened at the second attempt\nui-web-a11y: screen home-late opened at the second attempt', late.stderr);
  const never = await scan(['one', 'two-never', 'three'], ['home-never', 'about']);
  eq('UI-LAY-16 UI-WA-111 what never answers is named, the rest is scanned', 'SCREEN-FAILED - screen home-never open\nSTORY-FAILED src/btn/btn.tsx btn--hover open', never.findings);
  eq('UI-LAY-16 the run is red', 1, never.status);
  eq('UI-LAY-15 each was opened twice and the other screen once', '2 2 1', [never.asked['two-never'], never.asked['home-never'], never.asked.about].join(' '));
}, 'UI-LAY-15, UI-LAY-16, UI-WA-111, UI-WA-112 in a real browser');
