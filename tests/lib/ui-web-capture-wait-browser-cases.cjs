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

const path = require('path');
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
} else if (id === 'never--quiet') {
  box('rgb(0,255,0)');
  var n = 0;
  setInterval(function () { container.firstChild.setAttribute('data-n', String(n++)); }, 50);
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
  } finally {
    await r.close();
  }

  finish('the real screenshot renderer, with a real Chromium, waits for the content, the completed render and a quiet DOM of a story before it captures, fails a story that does not reach them, and keeps NO-ROOT for an empty container');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
