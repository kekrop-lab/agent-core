// tests/lib/ui-story-wait-phases-browser-cases.cjs — the cases of tests/ui-story-wait-phases-browser.test.sh (facts UI-WEB-302, UI-WEB-303,
// UI-WA-55, UI-WA-56): the REAL renderer of stack/ui-web and the REAL accessibility gate of stack/ui-react-native (its story scan is the
// shared core of stack/ui), each with a REAL Chromium on a synthetic static page that stands for a built Storybook. The story id picks the
// render phases the preview reports after the page marked itself shown: through `completed` to `afterEach` and `finished` faster than the
// 50 ms poll, already `finished` at load, stuck at an unknown phase (`aborted`), or `errored`. The bound of the renderer is passed short.
//
// CI-only: it needs Playwright, its Chromium and @axe-core/playwright (the job tests-playwright installs them). Without them it prints a
// SKIP line and exits 0, unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job), where their absence is a failure. Node core only apart
// from those packages.

'use strict';

const path = require('path');
const cp = require('child_process');
const { eq, check, put, finish, reached } = require('./ui-assert.cjs');
const fs = require('fs');
const fx = require('./ui-rn-fixture.cjs');

const REPO = fx.repo;
const png = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const browserLib = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const renderer = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));
const GATE = path.join(REPO, 'stack', 'ui-react-native', 'tooling', 'ui-rn-a11y.cjs');

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

const BOUND_MS = 2000;

// The gate as a child process; a run that has not ended in `limitMs` is killed, so a gate that hangs fails its case.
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

// One page for both layers: it carries the root attributes of each. What a story id does after it marked itself shown:
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sb</title><style>
body { margin: 0; }
</style></head><body>
<div id="storybook-root"></div>
<script>
var id = new URLSearchParams(location.search).get('id');
var body = document.body, container = document.getElementById('storybook-root');
body.setAttribute('data-ui-web-ds', 'DS-BTN'); body.setAttribute('data-ui-web-state', 'default');
body.setAttribute('data-ui-rn-ds', 'DS-BTN'); body.setAttribute('data-ui-rn-state', 'default'); body.className = 'sb-show-main';
container.innerHTML = '<div data-ds="DS-BTN@1" data-testid="DS-BTN@1" style="position:absolute;left:20px;top:40px;width:24px;height:24px;background:rgb(0,255,0)"><div role="button" tabindex="0" aria-label="Go" style="width:24px;height:24px"></div></div>';
function phase(p) { window.__STORYBOOK_PREVIEW__.currentRender.phase = p; }
if (id === 'phase--passes-through') {
  // Storybook 10: completed is transient. All three phases are over well within one 50 ms poll.
  window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: 'playing' } };
  setTimeout(function () { phase('completed'); setTimeout(function () { phase('afterEach'); setTimeout(function () { phase('finished'); }, 2); }, 2); }, 5);
} else if (id === 'phase--already-finished') {
  window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: 'finished' } };
} else if (id === 'phase--unknown') {
  window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: 'aborted' } };
} else if (id === 'phase--errored') {
  window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: 'errored' } };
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
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-WEB-302 the CI job has Playwright, its browser and @axe-core/playwright]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui story-wait phase cases need Playwright, its Chromium and @axe-core/playwright (CI-only: the tests-playwright job)\n');
    // A skip is a deliberate end without the summary: lift the guard.
    reached();
    return;
  }

  const root = fx.project();
  const sb = path.join(root, 'storybook-static');
  const IDS = ['phase--passes-through', 'phase--already-finished', 'phase--unknown', 'phase--errored'];
  const indexOf = (ids) => {
    const index = { v: 5, entries: {} };
    for (const id of ids) index.entries[id] = { type: 'story', id, name: id, title: id, importPath: './src/btn/btn.stories.tsx' };
    return index;
  };
  put(sb, 'index.json', indexOf(IDS));
  put(sb, 'iframe.html', PAGE);

  // ---- the screenshot renderer (UI-WEB-302, UI-WEB-303)
  const r = await renderer.create({ viewport: { width: 200, height: 100 }, storybookDir: sb, storyTimeoutMs: BOUND_MS });
  // The box is 24x24 at (20, 40); the shot adds the 8 px outset, so the box starts at (8, 8) in the image.
  const inBox = (res) => {
    if (res.png === null) return null;
    const d = png.decode(res.png);
    const ch = d.colorType === 6 ? 4 : 3;
    return Array.from(d.rows[16].subarray(16 * ch, 16 * ch + 3)).join(',');
  };
  const failure = async (storyId) => {
    try { await r.story(storyId); return { error: null }; } catch (e) { return { error: e }; }
  };
  try {
    const through = await r.story('phase--passes-through');
    eq('UI-WEB-302 a story whose render phase passes through completed to afterEach and finished within a poll is captured', '0,255,0', inBox(through));
    const finished = await r.story('phase--already-finished');
    eq('UI-WEB-302 a story whose render phase is already finished at load is captured', '0,255,0', inBox(finished));

    const unknown = await failure('phase--unknown');
    check('UI-WEB-303 a story stuck at an unknown render phase is a browser error that names the story and the render',
      unknown.error instanceof browserLib.BrowserError && /phase--unknown/.test(unknown.error.message) && /completed render/.test(unknown.error.message), unknown.error && unknown.error.message);
    const errored = await failure('phase--errored');
    check('UI-WEB-303 a story whose render ends in an error is a browser error that names the story, never a capture',
      errored.error instanceof browserLib.BrowserError && /phase--errored/.test(errored.error.message), errored.error && errored.error.message);
  } finally {
    await r.close();
  }

  // ---- the story scan of the gate (UI-WA-55, UI-WA-56): one story per run, so the run is its verdict
  const pages = path.join(root, 'screens');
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
      return gate(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, `out-phases-${n}`)], { UI_RN_APP_URL: server.url }, 120000);
    };
    for (const id of ['phase--passes-through', 'phase--already-finished']) {
      const res = await scan(id);
      check(`UI-WA-55 a story whose render phase ends in afterEach or finished (${id}) is scanned, not a failed run`, res.status === 0 && res.stdout.trim() === 'ui-rn-a11y: OK (2 states)', res.stdout + res.stderr);
    }
    const errored = await scan('phase--errored');
    eq('UI-WA-56 a story whose render ends in an error is still a failed run (exit)', 1, errored.status);
  } finally {
    await server.close();
  }

  finish('the real screenshot renderer and the real accessibility gate, with a real Chromium, take a story whose render phase went on from completed to afterEach and finished as rendered, and still fail a story stuck at an unknown phase or in error');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
