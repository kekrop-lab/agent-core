// tests/lib/ui-browser-settle-cases.cjs — the cases of tests/ui-browser-settle.test.sh (fact UI-WEB-28): settle() of
// stack/ui/tooling/ui-browser.cjs with a REAL Chromium waits for the icon files a stylesheet loads through the computed
// mask-image, -webkit-mask-image and background-image, ::before and ::after included, several url()s in one property included.
// The server answers the icon after a delay, so a capture taken too early has no icon pixels and settle() returns before the
// response is served. CI-only like the other real-browser tests: without Playwright and a browser it prints SKIP and exits 0,
// unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by the CI job tests-playwright). Node core only apart from Playwright.

'use strict';

const path = require('path');
const http = require('http');
const { check, eq, finish } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const browserLib = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const png = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-png.cjs'));

const DELAY_MS = 300;
// The delay of the served twin the data: case is compared against. Far above DELAY_MS: settle() has fixed costs of its own
// (a bound of 300 ms was crossed at 601 ms on a runner with 8 test files in parallel), so 300 ms is no margin. A settle() that
// waited for a data: icon like for a served file would take at least this long; under load it must stay well below.
const SLOW_DELAY_MS = 2000;
const RUNS = 3;
// Slack on top of the ceiling of settle() before a capture counts as hung.
const MARGIN_MS = 5000;
const CEILING_AND_MARGIN = browserLib.IMAGE_WAIT_MS + MARGIN_MS;
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" fill="#f00"/></svg>';
// The same icon inline: a data: URL needs no wait.
const ICON_DATA = `data:image/svg+xml;base64,${Buffer.from(ICON).toString('base64')}`;

// The icon is a red square, so red pixels in the capture are the icon. A box 40x40, white, with the icon (24x24) painted by the rule under test; red pixels in the capture are the icon.
const box = (rule) => `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#fff}
#box{position:relative;width:40px;height:40px;background:#fff}
${rule}
</style></head><body><div id="box" data-ds="X@1"></div></body></html>`;
const ICON_BOX = 'content:"";position:absolute;left:8px;top:8px;width:24px;height:24px;background:#f00;';

const PAGES = {
  'before-mask': box(`#box::before{${ICON_BOX}mask-image:url("icon.svg");mask-size:24px 24px}`),
  'before-webkit-mask': box(`#box::before{${ICON_BOX}-webkit-mask-image:url("icon.svg");-webkit-mask-size:24px 24px}`),
  'after-mask': box(`#box::after{${ICON_BOX}mask-image:url("icon.svg");mask-size:24px 24px}`),
  'background': box('#box{background:url("icon.svg") 8px 8px/24px 24px no-repeat #fff}'),
  // Two url()s in one property: both are delayed files and both must be awaited.
  'several': box(`#box::before{${ICON_BOX}mask-image:url("other.svg"),url("icon.svg");mask-size:24px 24px,24px 24px;mask-composite:add}`),
  'missing': box(`#box::before{${ICON_BOX}mask-image:url("missing.svg");mask-size:24px 24px}`),
  // A display:contents element has no box, yet its ::before is painted: the icon must be waited for and captured.
  'contents': `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#fff}
#box{position:relative;width:40px;height:40px;background:#fff}
#wrap{display:contents}
#wrap::before{${ICON_BOX}mask-image:url("icon.svg");mask-size:24px 24px}
</style></head><body><div id="box" data-ds="X@1"><div id="wrap"></div></div></body></html>`,
  // An icon whose response starts and never ends: settle() gives up at its ceiling and the capture goes ahead.
  'stalled': box(`#box::before{${ICON_BOX}mask-image:url("stall.svg");mask-size:24px 24px}`),
  // The same stalled file on elements that are not rendered: nothing is fetched for them, so settle() does not wait at all.
  'hidden': box(`#box{background:#fff}#gone{display:none;background:url("stall.svg")}#gone2::before{content:"";display:none;background:url("stall.svg")}`).replace('></div>', '></div><div id="gone"><p style="background:url(stall.svg)">x</p></div><div id="gone2"></div>'),
  // The twin of 'data' with a served file instead of the data: URL: how long a settle() that waits for the icon takes.
  'data-twin': box(`#box::before{${ICON_BOX}mask-image:url("slow.svg");mask-size:24px 24px}`),
  'data': box(`#box::before{${ICON_BOX}mask-image:url("${ICON_DATA}");mask-size:24px 24px}`),
};

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// Pages are answered at once, the .svg files after DELAY_MS; `served` counts the finished icon responses so a case can tell
// whether settle() returned before the file was served.
function server() {
  const state = { served: 0, asked: {} };
  const s = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://127.0.0.1').pathname.slice(1);
    state.asked[`/${name}`] = (state.asked[`/${name}`] || 0) + 1;
    if (name.startsWith('lz-')) { res.writeHead(200, { 'Content-Type': 'image/png' }).end(png.encodeRgba(1, 1, Buffer.from([0, 255, 0, 255]))); return; }
    // Never answered; close() ends the connection.
    if (name.startsWith('never-')) return;
    if (PAGES[name] !== undefined) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGES[name]); return; }
    if (name === 'icon.svg' || name === 'other.svg' || name === 'slow.svg') {
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
        res.end(ICON, () => { state.served++; });
      }, name === 'slow.svg' ? SLOW_DELAY_MS : DELAY_MS);
      return;
    }
    if (name === 'stall.svg') {
      // Headers sent, body never ended; the sockets are destroyed at close().
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      res.write(ICON.slice(0, 20));
      return;
    }
    // missing.svg and everything else: a failed icon, answered after the same delay.
    setTimeout(() => { res.writeHead(404).end(); }, DELAY_MS);
  });
  const sockets = new Set();
  s.on('connection', (socket) => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  return new Promise((resolve) => s.listen(0, '127.0.0.1', () => resolve({
    state,
    url: `http://127.0.0.1:${s.address().port}`,
    // A stalled response keeps its socket open: destroy them or close() never returns.
    close: () => new Promise((d) => { s.close(d); for (const socket of sockets) socket.destroy(); }),
  })));
}

// The number of pure red pixels of a PNG (the icon, painted red through the mask).
function redPixels(buf) {
  const img = png.decode(buf);
  const ch = img.colorType === 6 ? 4 : 3;
  let n = 0;
  for (const row of img.rows) {
    for (let x = 0; x < img.width; x++) {
      if (row[x * ch] === 255 && row[x * ch + 1] === 0 && row[x * ch + 2] === 0) n++;
    }
  }
  return n;
}

async function capture(browser, base, name, expectedIcons) {
  const context = await browserLib.newContext(browser, { width: 200, height: 100 });
  try {
    const page = await context.newPage();
    await page.goto(`${base.url}/${name}`, { waitUntil: 'domcontentloaded' });
    const before = base.state.served;
    const started = Date.now();
    // settle() gets its own stop: a regression that hangs it fails this case in seconds, by name, instead of waiting for the
    // per-test timeout of the CI runner.
    let stop = null;
    const guard = new Promise((resolve) => { stop = setTimeout(() => resolve('timeout'), browserLib.IMAGE_WAIT_MS + MARGIN_MS); });
    const outcome = await Promise.race([browserLib.settle(page).then(() => 'settled'), guard]);
    clearTimeout(stop);
    const settled = { ms: Date.now() - started, servedDuring: base.state.served - before, expected: expectedIcons, timedOut: outcome === 'timeout' };
    if (settled.timedOut) return { settled, red: -1 };
    const shot = await browserLib.shootRoot(page, 'X');
    return { settled, red: redPixels(shot) };
  } finally {
    await context.close();
  }
}

// UI-WEB-578: lazy images of every shape far below the fold, one path each, so the server says which were asked for.
const LAZY_SHAPES = ['lz-plain', 'lz-srcset', 'lz-picture', 'lz-picsrc', 'lz-hidden', 'lz-upper', 'lz-sizes'];
PAGES.shapes = `<!doctype html><html><head><meta charset="utf-8"></head><body><div style="height:20000px"></div>
<img loading="lazy" src="lz-plain.png">
<img loading="lazy" srcset="lz-srcset.png 1x">
<picture><source srcset="lz-picture.png"><img loading="lazy"></picture>
<picture><source srcset="lz-picsrc.png"><img loading="lazy" src="lz-fallback.png"></picture>
<div style="display:none"><img loading="lazy" src="lz-hidden.png"></div>
<img loading="LAZY" src="lz-upper.png">
<img loading="lazy" srcset="lz-sizes.png 50w" sizes="50px">
<img loading="lazy">
<script>window.changes = []; window.scrolls = 0;
addEventListener('scroll', function () { window.scrolls++; });
new MutationObserver(function (list) { list.forEach(function (m) { window.changes.push(Array.from(document.images).indexOf(m.target) + ':' + m.target.getAttribute('loading')); }); }).observe(document.body, { subtree: true, attributeFilter: ['loading'] });</script></body></html>`;
// Three images that are never answered (a lazy one far below the fold, one added by script, one of a stylesheet) beside an icon that is.
PAGES.never = box(`#box::before{${ICON_BOX}mask-image:url("icon.svg");mask-size:24px 24px}#side{width:4px;height:4px;background:url("stall.svg")}`)
  .replace('</body>', '<div id="side"></div><div style="height:20000px"></div><img id="lazy" loading="lazy" src="never-lazy.png"><script>var i = new Image(); i.src = "never-added.png"; document.body.appendChild(i);</script></body>');

// The number of bounds of the image wait that ran out in the page: a count of the timers of exactly that length that fired.
const countBounds = (ms) => {
  window.bounds = 0;
  const set = window.setTimeout;
  window.setTimeout = (fn, delay, ...rest) => set(delay === ms ? () => { window.bounds++; fn(); } : fn, delay, ...rest);
};

// settle() that does not end within HUNG_MS fails its case by name instead of running into the limit of the test.
const HUNG_MS = 60000;
async function ends(page) {
  let timer = null;
  const hung = new Promise((resolve) => { timer = setTimeout(() => resolve(false), HUNG_MS); });
  const done = await Promise.race([browserLib.settle(page).then(() => true), hung]);
  clearTimeout(timer);
  return done;
}

async function lazyCases(browser, base) {
  const context = await browserLib.newContext(browser, { width: 200, height: 100 });
  try {
    await context.addInitScript(countBounds, browserLib.IMAGE_WAIT_MS);
    const page = await context.newPage();
    await page.goto(`${base.url}/shapes`);
    check('UI-WEB-578 settle() ends on a page of lazy images far below the fold', await ends(page), 'still pending');
    const seen = await page.evaluate(() => ({ complete: Array.from(document.images).every((i) => i.complete && (i.naturalWidth > 0 || !i.getAttribute('src') && !i.getAttribute('srcset') && i.parentElement.tagName !== 'PICTURE')), attributes: Array.from(document.images).map((i) => i.getAttribute('loading')).join(' '), changes: window.changes.slice().sort().join(' '), scrolls: window.scrolls + window.scrollY, bounds: window.bounds }));
    eq('UI-WEB-578 every lazy image is asked for once, one hidden with display:none included', LAZY_SHAPES.map((n) => `${n} 1`).join(' '), LAZY_SHAPES.map((n) => `${n} ${base.state.asked[`/${n}.png`] || 0}`).join(' '));
    check('UI-WEB-578 every lazy image has loaded when settle() returns, with no bound run out', seen.complete && seen.bounds === 0, JSON.stringify(seen));
    eq('UI-WEB-578 the loading attribute is afterwards as before', 'lazy lazy lazy lazy lazy LAZY lazy lazy', seen.attributes);
    eq('UI-WEB-578 each image that had not loaded is set once and put back once, the one with no source is not touched', [0, 1, 2, 3, 4, 5, 6].flatMap((i) => [`${i}:${i === 5 ? 'LAZY' : 'lazy'}`, `${i}:eager`]).sort().join(' '), seen.changes);
    eq('UI-WEB-578 the page is not scrolled', 0, seen.scrolls);

    await page.goto(`${base.url}/never`, { waitUntil: 'domcontentloaded' });
    check('UI-WEB-578 settle() ends on images that are never answered', await ends(page), 'still pending');
    const red = redPixels(await browserLib.shootRoot(page, 'X'));
    check('UI-WEB-578 an image that is never answered does not keep the icon of a stylesheet from the capture', red >= 24 * 24 - 8, `red pixels: ${red}`);
    const after = () => page.evaluate(() => `${window.bounds} ${document.getElementById('lazy').getAttribute('loading')}`);
    eq('UI-WEB-578 the images of the elements and of a stylesheet cost one bound together, and the attribute is as before', '1 lazy', await after());
    check('UI-WEB-578 a second settle() of the same document ends', await ends(page), 'still pending');
    eq('UI-WEB-578 what did not answer is not waited for again in the same document', '1 lazy', await after());
    await page.evaluate(() => { document.getElementById('lazy').src = 'never-other.png'; });
    check('UI-WEB-578 settle() ends after the source of such an image changed', await ends(page), 'still pending');
    eq('UI-WEB-578 an image that asks for another file is waited for again', '2 lazy', await after());
  } finally {
    await context.close();
  }
}

async function main() {
  const playwright = available('playwright');
  let browser = null;
  if (playwright !== null) {
    try { browser = await browserLib.launch(); } catch (_) { /* no browser */ }
  }
  if (browser === null) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-WEB-28 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-browser settle cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    return;
  }
  const base = await server();
  try {
    await lazyCases(browser, base);
    for (let run = 1; run <= RUNS; run++) {
      for (const [name, files] of [['before-mask', 1], ['before-webkit-mask', 1], ['after-mask', 1], ['background', 1], ['several', 2], ['contents', 1]]) {
        const r = await capture(browser, base, name, files);
        const label = `UI-WEB-28 ${name} (run ${run})`;
        check(`${label}: settle() returns only after every icon response is served`, r.settled.servedDuring >= files, `served during settle: ${r.settled.servedDuring}, expected ${files}`);
        check(`${label}: the captured element carries the icon pixels`, r.red >= 24 * 24 - 8, `red pixels: ${r.red}`);
      }
      // A failed icon: settle() resolves within the ceiling plus margin (the capture's own stop), no icon is drawn.
      const missing = await capture(browser, base, 'missing', 0);
      check(`UI-WEB-28 a 404 icon lets settle() resolve, no hang (run ${run})`, !missing.settled.timedOut, `settle() still pending after ${CEILING_AND_MARGIN} ms`);
      eq(`UI-WEB-28 a 404 icon draws no icon (run ${run})`, 0, missing.red);
      // An icon whose response never ends: settle() gives up at its ceiling, not before, and the capture goes ahead.
      const stalled = await capture(browser, base, 'stalled', 0);
      check(`UI-WEB-28 a stalled icon response does not hang settle() (run ${run})`, !stalled.settled.timedOut, `settle() still pending after ${CEILING_AND_MARGIN} ms`);
      check(`UI-WEB-28 a stalled icon response is waited for up to the ceiling (run ${run})`, stalled.settled.ms >= browserLib.IMAGE_WAIT_MS - 250, `settled after ${stalled.settled.ms} ms`);
      // Elements that are not rendered fetch nothing: a stalled file on them costs no wait.
      const hidden = await capture(browser, base, 'hidden', 0);
      check(`UI-WEB-28 a stalled file on a display:none element or pseudo-element is not waited for (run ${run})`, !hidden.settled.timedOut && hidden.settled.ms < browserLib.IMAGE_WAIT_MS / 2, `settled after ${hidden.settled.ms} ms`);
      // A data: URL needs no wait: it resolves well before a served file of the same icon (SLOW_DELAY_MS). The twin proves the
      // bound is a real wait; the data: case must stay under it, not under a figure settle()'s own cost on a loaded runner can reach.
      const twin = await capture(browser, base, 'data-twin', 1);
      check(`UI-WEB-28 the served twin of the data: icon is waited for (run ${run})`, twin.settled.servedDuring >= 1 && twin.settled.ms >= SLOW_DELAY_MS - 250, `served during settle: ${twin.settled.servedDuring}, settle ${twin.settled.ms} ms`);
      const data = await capture(browser, base, 'data', 0);
      check(`UI-WEB-28 a data: icon is painted and needs no wait (run ${run})`, data.red >= 24 * 24 - 8 && data.settled.ms < SLOW_DELAY_MS, `red ${data.red}, settle ${data.settled.ms} ms`);
    }
  } finally {
    await browser.close();
    await base.close();
  }
}

main().then(() => finish('settle() waits for the icon files of mask-image, -webkit-mask-image and background-image, on ::before, ::after and the element itself and with several url()s, in a real browser; a 404 icon never hangs it and a data: icon needs no wait'))
  .catch((e) => { process.stderr.write(`FAIL [UI-WEB-28 settle cases]: ${e && e.stack || e}\n`); process.exit(1); });
