// tests/lib/ui-browser-late-root-cases.cjs — the case of tests/ui-browser-late-root.test.sh (fact UI-WEB-28): the REAL renderer of
// stack/ui-web with a REAL Chromium on a synthetic static page that stands for a built Storybook. A page image added at the load
// event (so the load event itself does not wait for it) loads in 2.5 s and keeps the first settle busy past 1.5 s. The root (its
// image takes 2 s) appears DURING that settle, which listed the images before: the root is then found at once with its image still
// loading. The timings decide, not the machine load: the load handler runs before the navigation returns.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright installs them). Without them it prints a SKIP line
// and exits 0, unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.
// Node core only apart from Playwright.

'use strict';

const path = require('path');
const http = require('http');
const { eq, tmp, put, finish, reached } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const png = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const renderer = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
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
    process.stdout.write('SKIP: ui-browser late-root case needs Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    // A skip is a deliberate end without the summary: lift the guard.
    reached();
    return;
  }

  const GREEN = png.encodeRgba(8, 8, Buffer.from(Array.from({ length: 64 }, () => [0, 255, 0, 255]).flat()));
  // The delay is the `ms` query of the request.
  const slow = http.createServer((req, res) => setTimeout(() => { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(GREEN); }, Number(new URL(req.url, 'http://x').searchParams.get('ms')) || 800));
  await new Promise((resolve) => slow.listen(0, '127.0.0.1', resolve));
  const root = tmp('ui-browser-late-root');
  const sb = path.join(root, 'storybook-static');
  put(sb, 'iframe.html', `<!doctype html><html><head><meta charset="utf-8"><style>
body { margin: 0; }
</style></head><body>
<script>
var body = document.body;
body.setAttribute('data-ui-web-ds', 'DS-BTN'); body.setAttribute('data-ui-web-state', 'default'); body.className = 'sb-show-main';
window.addEventListener('load', function () {
  var first = new Image(); first.width = 1; first.height = 1; first.src = 'http://127.0.0.1:${slow.address().port}/first.png?ms=2500'; body.appendChild(first);
  setTimeout(function () { var d = document.createElement('div'); d.setAttribute('data-ds', 'DS-BTN@1'); d.style.position = 'absolute'; d.style.left = '20px'; d.style.top = '40px'; var i = new Image(); i.width = 8; i.height = 8; i.style.display = 'block'; i.src = 'http://127.0.0.1:${slow.address().port}/root.png?ms=2000'; d.appendChild(i); body.appendChild(d); }, 1500);
});
</script></body></html>
`);

  const r = await renderer.create({ viewport: { width: 200, height: 100 }, storybookDir: sb });
  const dims = (buf) => { const d = png.decode(buf); return `${d.width}x${d.height}`; };
  try {
    const inSettle = await r.story('btn--late-image-in-settle');
    // The root is absolutely placed, so its box does not depend on line layout or font baseline: 8x8 at (20, 40). The shot is that box
    // plus the 8 px outset on every side (UI-WEB-27): 24x24, white margin all round, the green image on (8..15, 8..15).
    const at = (x, y) => { const d = png.decode(inSettle.png); const ch = d.colorType === 6 ? 4 : 3; return Array.from(d.rows[y].subarray(x * ch, x * ch + 3)).join(','); };
    eq('UI-WEB-28 the image of a root that appears while the first settle runs is awaited before the capture: it is green, not blank', '24x24 255,255,255 0,255,0 0,255,0 255,255,255',
      inSettle.png === null ? null : `${dims(inSettle.png)} ${at(0, 0)} ${at(8, 8)} ${at(15, 15)} ${at(16, 16)}`);
  } finally {
    await r.close();
    slow.closeAllConnections();
    await new Promise((resolve) => slow.close(resolve));
  }

  finish('the real screenshot renderer, with a real Chromium, waits for the image of a root that appears while the first settle runs and captures it green, not blank');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
