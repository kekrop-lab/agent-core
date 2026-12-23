// tests/lib/ui-web-capture-wait-browser-cases.cjs — the cases of tests/ui-web-capture-wait-browser.test.sh (facts UI-WEB-302, UI-WEB-303,
// UI-WEB-304): the REAL renderer of stack/ui-web with a REAL Chromium on one synthetic static page that stands for a built Storybook. The
// story id picks what the page does after it marked itself shown (`sb-show-main`): draws on later turns and goes still, never goes quiet,
// leaves its container empty, or reports a render phase of the preview (completed later, stuck, errored). The bound of the render and
// quiet-DOM waits is passed short (2 s) so the failing cases stay cheap.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright installs them). Without them it prints a SKIP line
// and exits 0, unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.
// Node core only apart from Playwright.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { pathToFileURL } = require('url');
const { eq, check, tmp, put, finish, reached } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const png = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const browserLib = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const renderer = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

const BOUND_MS = 2000;
// UI-WEB-578: a capture that waits for ever fails its case after this long instead of running into the limit of the test.
const HUNG_MS = 60000;
const bounded = (work) => {
  let timer = null;
  const hung = new Promise((resolve) => { timer = setTimeout(() => resolve(null), HUNG_MS); });
  return Promise.race([work, hung]).finally(() => clearTimeout(timer));
};
// A red image far below the fold: red pixels in a capture are that image.
const LAZY_HTML = '<div data-ds="DS-BTN@1" style="width:100px"><div style="height:6000px"></div><img alt="" loading="lazy" src="red.png" width="20" height="20"></div>';
const redPixels = (buf) => {
  const d = png.decode(buf);
  const ch = d.colorType === 6 ? 4 : 3;
  return d.rows.reduce((n, row) => { for (let x = 0; x < d.width; x++) if (row[x * ch] === 255 && row[x * ch + 1] === 0 && row[x * ch + 2] === 0) n++; return n; }, 0);
};

async function main() {
  const playwright = available('playwright');
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-WEB-302 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-web capture-wait cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    // A skip is a deliberate end without the summary: lift the guard.
    reached();
    return;
  }

  const root = tmp('ui-web-capture-wait');
  const sb = path.join(root, 'storybook-static');
  put(sb, 'red.png', png.encodeRgba(1, 1, Buffer.from([255, 0, 0, 255])));
  put(root, 'lazy.html', `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}</style></head><body>${LAZY_HTML.replace('red.png', 'storybook-static/red.png')}</body></html>`);
  put(sb, 'iframe.html', `<!doctype html><html><head><meta charset="utf-8"><style>
body { margin: 0; }
</style></head><body>
<div id="storybook-root"></div>
<script>
var id = new URLSearchParams(location.search).get('id');
var body = document.body, container = document.getElementById('storybook-root');
body.setAttribute('data-ui-web-ds', 'DS-BTN'); body.setAttribute('data-ui-web-state', 'default'); body.className = 'sb-show-main';
function box(color) {
  container.innerHTML = '<div data-ds="DS-BTN@1" style="position:absolute;left:20px;top:40px;width:8px;height:8px;background:' + color + '"></div>';
}
if (id === 'late--still') {
  // Drawn on later turns, 150 ms apart (less than the 300 ms of quiet), green only at the end.
  box('rgb(255,0,0)');
  var colors = ['rgb(0,0,255)', 'rgb(255,255,0)', 'rgb(255,0,255)', 'rgb(0,255,255)', 'rgb(0,0,0)', 'rgb(0,255,0)'];
  colors.forEach(function (c, i) { setTimeout(function () { box(c); }, 150 * (i + 1)); });
} else if (id === 'stalled--draws') {
  // UI-WA-88: the main thread is stalled for 450 ms again and again; 30 ms after each stall a timer draws, and after the last one green.
  box('rgb(255,0,0)');
  var cycle = 0;
  (function stall() {
    var end = performance.now() + 450; while (performance.now() < end) { /* busy */ }
    var last = ++cycle === 12;
    setTimeout(function () { box(last ? 'rgb(0,255,0)' : (cycle % 2 ? 'rgb(0,0,255)' : 'rgb(255,0,0)')); }, 30);
    if (!last) setTimeout(stall, 60);
  })();
} else if (id.indexOf('chunked--') === 0) {
  // UI-WA-88: long tasks back to back, with no mutation in between; green only after the last one.
  var S = { 'chunked--long': [500, 0, 20], 'chunked--short': [120, 0, 30], 'chunked--paused': [500, 30, 8] }[id];
  box('rgb(255,0,0)');
  var done = 0;
  setTimeout(function go() {
    var end = performance.now() + S[0]; while (performance.now() < end) { /* busy */ }
    if (++done < S[2]) setTimeout(go, S[1]); else box('rgb(0,255,0)');
  }, 0);
} else if (id === 'never--quiet') {
  box('rgb(0,255,0)');
  var n = 0;
  setInterval(function () { container.firstChild.setAttribute('data-n', String(n++)); }, 50);
} else if (id === 'lazy--element') {
  container.innerHTML = ${JSON.stringify(LAZY_HTML)};
} else if (id === 'lazy--screen') {
  body.removeAttribute('data-ui-web-ds'); body.setAttribute('data-ui-web-screen', 'SCR-LAZY');
  container.innerHTML = ${JSON.stringify(LAZY_HTML)};
} else if (id === 'empty--container') {
  // The container stays empty and no root ever appears.
} else if (id === 'no--container') {
  // No story container at all, as on a page that is no Storybook; a screen story, so no wait for a root follows.
  container.remove();
  body.removeAttribute('data-ui-web-ds'); body.setAttribute('data-ui-web-screen', 'SCR-HOME');
  body.appendChild(document.createTextNode('static page'));
} else if (id === 'phase--completes') {
  box('rgb(255,0,0)');
  window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: 'playing' } };
  setTimeout(function () { box('rgb(0,255,0)'); window.__STORYBOOK_PREVIEW__.currentRender.phase = 'completed'; }, 600);
} else if (id === 'phase--stuck') {
  box('rgb(0,255,0)');
  window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: 'playing' } };
} else if (id === 'phase--errored') {
  box('rgb(0,255,0)');
  window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: 'errored' } };
} else {
  box('rgb(0,255,0)');
}
</script></body></html>
`);

  const r = await renderer.create({ viewport: { width: 200, height: 100 }, storybookDir: sb, storyTimeoutMs: BOUND_MS });
  const pixel = (buf, x, y) => { const d = png.decode(buf); const ch = d.colorType === 6 ? 4 : 3; return Array.from(d.rows[y].subarray(x * ch, x * ch + 3)).join(','); };
  // The box is 8x8 at (20, 40); the shot adds the 8 px outset, so the box starts at (8, 8) in the image.
  const inBox = (res) => (res.png === null ? null : pixel(res.png, 12, 12));
  const failure = async (storyId) => {
    const started = Date.now();
    try { await r.story(storyId); return { error: null, ms: Date.now() - started }; } catch (e) { return { error: e, ms: Date.now() - started }; }
  };
  try {
    const first = await r.story('late--still');
    const second = await r.story('late--still');
    eq('UI-WEB-302 a story drawn on later turns is captured once it went still: its last drawing is in the image', '0,255,0', inBox(first));
    check('UI-WEB-304 a story drawn on later turns gives the same image in every capture', first.png !== null && second.png !== null && first.png.equals(second.png));

    const never = await failure('never--quiet');
    check('UI-WEB-303 a page that never goes quiet is a browser error that names the story and the quiet DOM',
      never.error instanceof browserLib.BrowserError && /never--quiet/.test(never.error.message) && /quiet/.test(never.error.message), never.error && never.error.message);
    check(`UI-WEB-303 the browser error of a page that never goes quiet comes within the bound (${BOUND_MS} ms) and not at once`, never.ms >= BOUND_MS - 200 && never.ms < BOUND_MS + 8000, `${never.ms} ms`);

    const started = Date.now();
    const empty = await r.story('empty--container');
    const emptyMs = Date.now() - started;
    eq('UI-WEB-303 an element story whose container stays empty is NO-ROOT, not an error', 'DS-BTN default null', `${empty.ds} ${empty.state} ${empty.png}`);
    check('UI-WEB-302 an element story whose container stays empty is NO-ROOT within about 10 s', emptyMs >= 9000 && emptyMs < 20000, `${emptyMs} ms`);

    const startedNo = Date.now();
    const noContainer = await r.story('no--container');
    const noContainerMs = Date.now() - startedNo;
    eq('UI-WEB-303 a page with no story container is captured as the screen story it is', 'SCR-HOME default true', `${noContainer.screen} ${noContainer.state} ${noContainer.geometry !== null}`);
    check('UI-WEB-303 a page with no story container skips the wait for content and is captured well under 10 s', noContainerMs < 5000, `${noContainerMs} ms`);

    const completes = await r.story('phase--completes');
    eq('UI-WEB-302 a story whose render phase completes later is captured after it: its drawing at the completed render is in the image', '0,255,0', inBox(completes));
    const stuck = await failure('phase--stuck');
    check('UI-WEB-303 a story that does not reach the completed render is a browser error that names the story and the render',
      stuck.error instanceof browserLib.BrowserError && /phase--stuck/.test(stuck.error.message) && /completed render/.test(stuck.error.message), stuck.error && stuck.error.message);
    const errored = await failure('phase--errored');
    check('UI-WEB-303 a story whose render ends in an error is a browser error that names the story, never a capture',
      errored.error instanceof browserLib.BrowserError && /phase--errored/.test(errored.error.message), errored.error && errored.error.message);
    const none = await r.story('plain--static');
    eq('UI-WEB-303 a page with no render phase skips only that wait and is captured', '0,255,0', inBox(none));
    const element = await bounded(r.story('lazy--element'));
    check('UI-WEB-578 the capture of an element story shows the lazy image far below the fold', element !== null && redPixels(element.png) === 400, element === null ? 'hung' : String(redPixels(element.png)));
    if (element !== null) {
      const screen = await bounded(r.screenStory('lazy--screen', 200));
      check('UI-WEB-578 the whole-page capture of a screen story shows the lazy image far below the fold', screen !== null && redPixels(screen.png) === 400, screen === null ? 'hung' : String(redPixels(screen.png)));
    }
  } finally {
    await r.close();
  }

  // UI-WEB-578: the command of the Designer's check, on a page read from disk.
  const shot = cp.spawnSync(process.execPath, [path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-shot.cjs'), path.join(root, 'lazy.html'), '--out', path.join(root, 'shot'), '--root', root], { encoding: 'utf8', timeout: HUNG_MS });
  const shotFile = path.join(root, 'shot', 'lazy.png');
  check('UI-WEB-578 ui-web-shot ends and its image shows the lazy image far below the fold', shot.status === 0 && redPixels(fs.readFileSync(shotFile)) === 400, `status ${shot.status} ${shot.signal} ${shot.stderr}`);

  // UI-WA-88: the stalls take some 6 s, so this story needs the renderer's own story timeout, not the short one of the failing cases.
  const patient = await renderer.create({ viewport: { width: 200, height: 100 }, storybookDir: sb });
  try {
    eq('UI-WA-88 UI-WEB-302 a story on a page that stalls again and again is waited for until its last drawing has come', '0,255,0', inBox(await patient.story('stalled--draws')));
    for (const shape of ['long', 'short', 'paused']) {
      eq(`UI-WA-88 UI-WEB-302 a story rendered in long tasks back to back (${shape}) is captured after the change that follows the last one`, '0,255,0', inBox(await patient.story(`chunked--${shape}`)));
    }
  } finally {
    await patient.close();
  }

  // UI-WEB-303: a page that is gone during the wait of a story is the error of the browser, at once and with its own text; the wait of a
  // screen (retryErrors) goes on to its bound instead and is not quiet.
  const browser = await browserLib.launch();
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`${pathToFileURL(path.join(sb, 'iframe.html')).href}?id=never--quiet`);
    setTimeout(() => { page.close().catch(() => {}); }, 500);
    let error = null;
    try { await browserLib.waitForStoryRendered(page, 'never--quiet', { storyTimeoutMs: 8000 }); } catch (e) { error = e; }
    check('UI-WEB-303 a page closed during the wait of a story fails at once with the text of the browser, not as a DOM that is not quiet',
      error !== null && !(error instanceof browserLib.BrowserError) && /closed/i.test(error.message), error && error.message);
    eq('UI-WA-47 the wait of a screen on a page that is gone ends at its bound and is not quiet', false, await browserLib.waitQuiet(page, 300, Date.now() + 500, { retryErrors: true }));
  } finally {
    await browser.close();
  }

  // UI-WA-88: what the time of an answer says must not decide. A page is wrapped so that the looks of the wait meet what a loaded machine
  // does to them, the same way on every machine: its answers come late, or the loop of Node is held after each one, so that the next look
  // is sent at the end of a long task and is answered at once. The page's own record of its long tasks decides instead.
  const looking = await browserLib.launch();
  try {
    const context = await looking.newContext();
    // A new page for each case: the timers of a page outlive setContent.
    const open = async (html) => { const page = await context.newPage(); await page.setContent(html); return page; };
    const answeredLate = (page) => ({ evaluate: async (fn, arg) => { const answer = await page.evaluate(fn, arg); await new Promise((resolve) => setTimeout(resolve, 80)); return answer; } });
    const nodeHeld = (page) => ({ evaluate: async (fn, arg) => { const answer = await page.evaluate(fn, arg); setImmediate(() => { const end = performance.now() + 90; while (performance.now() < end) { /* held */ } }); return answer; } });
    const still = '<p id="t">still</p>';
    eq('UI-WA-88 UI-WA-47 a quiet page whose every answer is late, as on a loaded machine, is quiet', true, await browserLib.waitQuiet(answeredLate(await open(still)), 300, Date.now() + 30000));
    // 30 tasks of 120 ms back to back, the DOM changed only after the last one: in the page itself, or in a child frame of it.
    const tasks = (target) => `var n = 0; setTimeout(function go() { var end = performance.now() + 120; while (performance.now() < end) { /* busy */ } if (++n < 30) setTimeout(go, 0); else ${target}.getElementById('t').textContent = 'after'; }, 0);`;
    for (const [where, html] of [['the page', `<p id="t">before</p><script>${tasks('document')}</script>`], ['a child frame', `<p id="t">before</p><iframe srcdoc="<script>${tasks('parent.document')}</script>"></iframe>`]]) {
      const page = await open(html);
      const quiet = await browserLib.waitQuiet(nodeHeld(page), 300, Date.now() + 30000);
      eq(`UI-WA-88 long tasks of ${where} back to back are no quiet while the loop of Node is held: quiet only after the change that follows them`, 'true after', `${quiet} ${await page.textContent('#t')}`);
    }
    // A page that replaced PerformanceObserver, or has none, is judged without the record of tasks, and its wait still ends.
    for (const [how, script] of [['replaced', 'window.PerformanceObserver = function () { return { observe: function () {}, takeRecords: function () {} }; };'], ['removed', 'delete window.PerformanceObserver;']]) {
      eq(`UI-WA-47 a quiet page whose PerformanceObserver is ${how} is quiet`, true, await browserLib.waitQuiet(await open(`${still}<script>${script}</script>`), 300, Date.now() + 30000));
      const changing = await open(`${still}<script>${script} setInterval(function () { document.getElementById('t').textContent = Math.random(); }, 50);</script>`);
      eq(`UI-WA-47 a page that keeps changing and whose PerformanceObserver is ${how} ends at its bound, not quiet`, false, await browserLib.waitQuiet(changing, 300, Date.now() + 1500));
    }
  } finally {
    await looking.close();
  }

  finish('the real screenshot renderer, with a real Chromium, waits for the content, the completed render and a quiet DOM of a story before it captures, fails a story that does not reach them, and keeps NO-ROOT for an empty container');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
