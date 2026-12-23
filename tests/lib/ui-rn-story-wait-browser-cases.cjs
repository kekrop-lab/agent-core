// tests/lib/ui-rn-story-wait-browser-cases.cjs — the cases of tests/ui-rn-story-wait-browser.test.sh (facts UI-RN-74, UI-RN-75, UI-WA-55,
// UI-WA-56, UI-RNA-56): the REAL screenshot renderer of stack/ui-react-native and the REAL accessibility gate of that layer
// (tooling/ui-rn-a11y.cjs, whose story scan is the shared core of stack/ui), each with a REAL Chromium on a synthetic static page that
// stands for a built Storybook. The story id picks what the page does after it marked itself shown (`sb-show-main`): draws on later turns
// and goes still, never goes quiet, leaves its container empty, or reports a render phase of the preview (completed later, stuck, errored).
// The bound of the render and quiet-DOM waits of the renderer is passed short (2 s); the gate has no such knob, so only the cases that end
// at once (a render phase that errored) are run through it as a failure.
//
// CI-only: it needs Playwright, its Chromium and @axe-core/playwright (the job tests-playwright installs them). Without them it prints a
// SKIP line and exits 0, unless UI_RN_A11Y_REQUIRE_BROWSER=1 (set by that job), where their absence is a failure. Node core only apart
// from those packages.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { eq, check, tmp, put, finish, reached } = require('./ui-assert.cjs');
const fx = require('./ui-rn-fixture.cjs');

const REPO = fx.repo;
const png = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const browserLib = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const renderer = require(path.join(REPO, 'stack', 'ui-react-native', 'tooling', 'ui-rn-renderer.cjs'));
const GATE = path.join(REPO, 'stack', 'ui-react-native', 'tooling', 'ui-rn-a11y.cjs');

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

const BOUND_MS = 2000;

// The gate as a child process: the exit status and both streams. A run that has not ended in `limitMs` is killed, so a gate that hangs fails its case.
function gate(args, env, limitMs) {
  return new Promise((resolve) => {
    const child = cp.spawn(process.execPath, [GATE, ...args], { env: Object.assign({}, process.env, env || {}) });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); }, limitMs);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }); });
  });
}

// The page of a built Storybook for both parts. `data-testid` is the root attribute of the layer. What a story id does after it marked itself shown:
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sb</title><style>
body { margin: 0; }
</style></head><body>
<div id="storybook-root"></div>
<script>
var id = new URLSearchParams(location.search).get('id');
var body = document.body, container = document.getElementById('storybook-root');
body.setAttribute('data-ui-rn-ds', 'DS-BTN'); body.setAttribute('data-ui-rn-state', 'default'); body.className = 'sb-show-main';
// The box is 24x24 and has no accessible name until its last drawing: an early scan finds a button with no name, a late one a clean story.
function box(color, named) {
  container.innerHTML = '<div data-testid="DS-BTN@1" style="position:absolute;left:20px;top:40px;width:24px;height:24px;background:' + color + '"><div role="button" tabindex="0"' + (named ? ' aria-label="Go"' : '') + ' style="width:24px;height:24px"></div></div>';
}
if (id === 'late--still') {
  // Drawn on later turns, 150 ms apart (less than the 300 ms of quiet), green and named only at the end.
  box('rgb(255,0,0)', false);
  var colors = ['rgb(0,0,255)', 'rgb(255,255,0)', 'rgb(255,0,255)', 'rgb(0,255,255)', 'rgb(0,0,0)'];
  colors.forEach(function (c, i) { setTimeout(function () { box(c, false); }, 150 * (i + 1)); });
  setTimeout(function () { box('rgb(0,255,0)', true); }, 150 * (colors.length + 1));
} else if (id === 'stalled--draws') {
  // UI-WA-88: the main thread is stalled for 450 ms again and again; 30 ms after each stall a timer draws, after the last one green and named.
  box('rgb(255,0,0)', false);
  var cycle = 0;
  // Starts after the load event, so the stalls are those of the waits.
  addEventListener('load', function () { setTimeout(function stall() {
    var end = performance.now() + 450; while (performance.now() < end) { /* busy */ }
    var last = ++cycle === 12;
    setTimeout(function () { box(last ? 'rgb(0,255,0)' : (cycle % 2 ? 'rgb(0,0,255)' : 'rgb(255,0,0)'), last); }, 30);
    if (!last) setTimeout(stall, 60);
  }, 0); });
} else if (id === 'never--quiet') {
  box('rgb(0,255,0)', true);
  var n = 0;
  setInterval(function () { container.firstChild.setAttribute('data-n', String(n++)); }, 50);
} else if (id === 'empty--container') {
  // The container stays empty and no root ever appears.
} else if (id === 'phase--completes') {
  box('rgb(255,0,0)', false);
  window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: 'playing' } };
  setTimeout(function () { box('rgb(0,255,0)', true); window.__STORYBOOK_PREVIEW__.currentRender.phase = 'completed'; }, 600);
} else if (id === 'phase--stuck') {
  box('rgb(0,255,0)', true);
  window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: 'playing' } };
} else if (id === 'phase--errored') {
  box('rgb(0,255,0)', true);
  window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: 'errored' } };
} else {
  box('rgb(0,255,0)', true);
}
</script></body></html>
`;

async function main() {
  const playwright = available('playwright');
  const axe = available('@axe-core/playwright');
  let launchable = false;
  if (playwright !== null && axe !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_RN_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-RN-74 the CI job has Playwright, its browser and @axe-core/playwright]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-rn story-wait cases need Playwright, its Chromium and @axe-core/playwright (CI-only: the tests-playwright job)\n');
    // A skip is a deliberate end without the summary: lift the guard.
    reached();
    return;
  }

  const root = fx.project();
  const sb = path.join(root, 'storybook-static');
  const IDS = ['late--still', 'never--quiet', 'empty--container', 'phase--completes', 'phase--stuck', 'phase--errored', 'plain--static', 'stalled--draws'];
  const indexOf = (ids) => {
    const index = { v: 5, entries: {} };
    for (const id of ids) index.entries[id] = { type: 'story', id, name: id, title: id, importPath: './src/btn/btn.stories.tsx' };
    return index;
  };
  put(sb, 'index.json', indexOf(IDS));
  put(sb, 'iframe.html', PAGE);

  // ---- the screenshot renderer (UI-RN-74, UI-RN-75)
  const r = await renderer.create({ viewport: { width: 200, height: 100 }, storybookDir: sb, root, storyTimeoutMs: BOUND_MS });
  // The box is 24x24 and the shot is the box itself (no outset in this layer): its middle pixel.
  const inBox = (res) => {
    if (res.png === null) return null;
    const d = png.decode(res.png);
    const ch = d.colorType === 6 ? 4 : 3;
    return Array.from(d.rows[12].subarray(12 * ch, 12 * ch + 3)).join(',');
  };
  const failure = async (storyId) => {
    const started = Date.now();
    try { await r.story(storyId); return { error: null, ms: Date.now() - started }; } catch (e) { return { error: e, ms: Date.now() - started }; }
  };
  try {
    const first = await r.story('late--still');
    const second = await r.story('late--still');
    eq('UI-RN-74 a story drawn on later turns is captured once it went still: its last drawing is in the image', '0,255,0', inBox(first));
    check('UI-RN-75 a story drawn on later turns gives the same image in every capture', first.png !== null && second.png !== null && first.png.equals(second.png));

    const never = await failure('never--quiet');
    check('UI-RN-75 a page that never goes quiet is a browser error that names the story and the quiet DOM',
      never.error instanceof browserLib.BrowserError && /never--quiet/.test(never.error.message) && /quiet/.test(never.error.message), never.error && never.error.message);
    check(`UI-RN-75 the browser error of a page that never goes quiet comes within the bound (${BOUND_MS} ms) and not at once`, never.ms >= BOUND_MS - 200 && never.ms < BOUND_MS + 8000, `${never.ms} ms`);

    const started = Date.now();
    const empty = await r.story('empty--container');
    const emptyMs = Date.now() - started;
    eq('UI-RN-75 a story whose container stays empty is no error and has no root: no image', 'DS-BTN default null', `${empty.ds} ${empty.state} ${empty.png}`);
    check('UI-RN-74 a story whose container stays empty is given about 10 s for content', emptyMs >= 9000 && emptyMs < 20000, `${emptyMs} ms`);

    const completes = await r.story('phase--completes');
    eq('UI-RN-74 a story whose render phase completes later is captured after it: its drawing at the completed render is in the image', '0,255,0', inBox(completes));
    const stuck = await failure('phase--stuck');
    check('UI-RN-75 a story that does not reach the completed render is a browser error that names the story and the render',
      stuck.error instanceof browserLib.BrowserError && /phase--stuck/.test(stuck.error.message) && /completed render/.test(stuck.error.message), stuck.error && stuck.error.message);
    const errored = await failure('phase--errored');
    check('UI-RN-75 a story whose render ends in an error is a browser error that names the story, never a capture',
      errored.error instanceof browserLib.BrowserError && /phase--errored/.test(errored.error.message), errored.error && errored.error.message);
    const none = await r.story('plain--static');
    eq('UI-RN-75 a page with no render phase skips only that wait and is captured', '0,255,0', inBox(none));
  } finally {
    await r.close();
  }

  // UI-WA-88: the stalls take some 6 s, so this story needs the renderer's own story timeout, not the short one of the failing cases.
  const patient = await renderer.create({ viewport: { width: 200, height: 100 }, storybookDir: sb, root });
  try {
    eq('UI-WA-88 UI-RN-74 a story on a page that stalls again and again is captured once its last drawing has come', '0,255,0', inBox(await patient.story('stalled--draws')));
  } finally {
    await patient.close();
  }

  // ---- the story scan of the gate (UI-WA-55, UI-WA-56, UI-RNA-56): one story per run, so the run is its verdict
  const pages = tmp('ui-rn-story-wait-screens');
  put(pages, 'clean.html', '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Clean</title></head><body><main><h1>Clean</h1><p><button type="button">Save</button></p></main></body></html>\n');
  const server = await browserLib.serveStatic(pages);
  try {
    put(root, '.claude/ui-react-native.json', { screens: [{ id: 'clean', path: '/clean.html' }] });
    put(root, 'btn.txt', 'DS-BTN\n');
    put(root, 'src/ui/base/controls/btn/design/btn.json', Object.assign(JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8')), {
      states: [{ name: 'default', sample: 'src/ui/base/controls/btn/design/samples/default.sample.tsx' }],
    }));
    let n = 0;
    const scan = (storyId) => {
      put(sb, 'index.json', indexOf([storyId]));
      n += 1;
      return gate(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, `out-wait-${n}`)], { UI_RN_APP_URL: server.url }, 120000);
    };
    const late1 = await scan('late--still');
    const late2 = await scan('late--still');
    eq('UI-WA-55 a story drawn on later turns is scanned once it went still: its last drawing has no finding (exit)', 0, late1.status);
    eq('UI-WA-55 UI-RNA-56 a story drawn on later turns is scanned once it went still: the OK line with the story and the screen', 'ui-rn-a11y: OK (2 states)', late1.stdout.trim());
    check('UI-WA-56 a story drawn on later turns gives the same result in every run', late1.status === late2.status && late1.stdout === late2.stdout && late1.stderr === late2.stderr, `${late1.stdout} | ${late2.stdout}`);

    const stalled = await scan('stalled--draws');
    check('UI-WA-88 UI-WA-55 a story on a page that stalls again and again is scanned once its last drawing has come', stalled.status === 0 && stalled.stdout.trim() === 'ui-rn-a11y: OK (2 states)', stalled.stdout + stalled.stderr);

    const completes = await scan('phase--completes');
    check('UI-WA-55 a story whose render phase completes later is scanned after it', completes.status === 0 && completes.stdout.trim() === 'ui-rn-a11y: OK (2 states)', completes.stdout + completes.stderr);

    const errored = await scan('phase--errored');
    eq('UI-WA-56 a story whose render ends in an error is a failed run (exit)', 1, errored.status);
    check('UI-WA-56 UI-RNA-56 one message on standard error names the story, no OK line',
      errored.stderr.trim() === 'ui-rn-a11y: the story phase--errored failed to render or its play function threw' && !/OK/.test(errored.stdout), errored.stderr + errored.stdout);

    const plainStarted = Date.now();
    const plain = await scan('plain--static');
    check('UI-WA-56 a page with no render phase skips only that wait and is scanned', plain.status === 0 && plain.stdout.trim() === 'ui-rn-a11y: OK (2 states)', plain.stdout + plain.stderr);
    const plainMs = Date.now() - plainStarted;

    // An empty container is no failure of the waits: the story is NO-ROOT after the ONE 10 s the content wait and the root wait share
    // (UI-WA-55). A hand-off of the left-over bound from openStory to checkRoot that broke would cost 10 s + 10 s. The scan includes the
    // start of the browser and the screen, so the story part is read against the scan of a story that is there at once. The shared 10 s
    // starts before parts of the scan the baseline also spends (a correct run measured ~5.3 s over it), so only an upper bound holds:
    // a double wait adds a full 10 s on top of that (~15 s), which the bound still fails.
    const emptyStarted = Date.now();
    const empty = await scan('empty--container');
    const emptyMs = Date.now() - emptyStarted;
    eq('UI-WA-55 UI-RNA-56 a story whose container stays empty is a NO-ROOT finding, not a failed render (exit)', 1, empty.status);
    check('UI-WA-55 UI-RNA-56 a story whose container stays empty is the one NO-ROOT line of its element and state, and no message on standard error',
      /^NO-ROOT \S*src\/btn\/btn\.stories\.tsx DS-BTN default$/.test(empty.stdout.trim()) && empty.stderr.trim() === '', empty.stdout + empty.stderr);
    check('UI-WA-55 the content wait and the root wait of a story whose container stays empty share one 10 s', emptyMs - plainMs < 12000, `${emptyMs - plainMs} ms over the scan of a story that is there at once`);
  } finally {
    await server.close();
  }

  finish('the real screenshot renderer and the real accessibility gate of the React Native layer, with a real Chromium, wait for the content, the completed render and a quiet DOM of a story before they capture or scan it, fail a story that does not reach them, and keep NO-ROOT for an empty container');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
