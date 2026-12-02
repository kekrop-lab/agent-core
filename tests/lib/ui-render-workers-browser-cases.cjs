// tests/lib/ui-render-workers-browser-cases.cjs — the cases of tests/ui-render-workers-browser.test.sh (facts UI-LAY-8, UI-LAY-10, UI-LAY-9,
// UI-WEB-132, UI-RN-72, UI-WA-53, UI-WA-27): the pages of one browser used at once, in a REAL Chromium. The real web renderer, the real
// React Native renderer and the real driver of the accessibility gate are each made with 4 workers and given more concurrent calls than
// workers, on a synthetic static page that stands for a built Storybook; what comes back must be what the same calls give with 1 worker, call
// by call. Counted through the exports of the browser module: the contexts made (4 for 4 workers, 1 for 1: a pool that ignores its size or
// shares one page fails), the static servers started (one, though the first calls race), and the contexts alive (a worker that takes a
// screen state gives up its story page, so the pages never exceed the workers).
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright has them). Without them it prints a SKIP line and exits 0, unless
// UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.

'use strict';

const crypto = require('crypto');
const path = require('path');
const { check, eq, tmp, put, finish, reached } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(REPO, 'stack', 'ui', 'tooling');
const browserLib = require(path.join(TOOLING, 'ui-browser.cjs'));
const { runPool } = require(path.join(TOOLING, 'ui-workers.cjs'));
const a11yCore = require(path.join(TOOLING, 'ui-a11y-core.cjs'));
const webRenderer = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));
const rnRenderer = require(path.join(REPO, 'stack', 'ui-react-native', 'tooling', 'ui-rn-renderer.cjs'));

const COUNT = 12;
const VIEWPORT = { width: 200, height: 100 };
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// What the module's exports see: contexts made and alive (with the most alive at once), static servers started.
function instrument() {
  const real = { newContext: browserLib.newContext, serveStatic: browserLib.serveStatic };
  const seen = { made: 0, live: 0, peak: 0, servers: 0 };
  browserLib.newContext = async (...args) => {
    const context = await real.newContext(...args);
    seen.made++;
    seen.live++;
    seen.peak = Math.max(seen.peak, seen.live);
    const close = context.close.bind(context);
    context.close = async () => { seen.live--; return close(); };
    return context;
  };
  browserLib.serveStatic = async (...args) => { seen.servers++; return real.serveStatic(...args); };
  return {
    seen,
    reset() { seen.made = 0; seen.live = 0; seen.peak = 0; seen.servers = 0; },
    restore() { Object.assign(browserLib, real); },
  };
}

// The story page: the story named by ?id=<anything>--<n> shows after a time that falls with n, so the later stories are ready first, and its
// root is a box of a colour of its own. `attrs` names the attributes of <body> and of the root (the layer's own); `blockedImage` makes the
// even stories request an image from a host the context refuses (the driver keeps the request with the label of the page).
const storyPage = (attrs, blockedImage) => `<!doctype html><html><head><meta charset="utf-8"><style>
body { margin: 0; }
.box { position: absolute; left: 10px; top: 10px; width: 30px; height: 20px; }
</style></head><body>
<div id="storybook-root"></div>
<script>
var id = new URLSearchParams(location.search).get('id');
var n = Number(id.split('--').pop());
var body = document.body;
setTimeout(function () {
  var d = document.createElement('div');
  d.className = 'box';
  d.setAttribute(${JSON.stringify(attrs.root)}, 'DS-S' + n + '@1');
  d.style.background = 'rgb(' + (n * 20) + ', ' + (255 - n * 20) + ', 90)';
  body.appendChild(d);
  if (${blockedImage ? 'n % 2 === 0' : 'false'}) { var i = new Image(); i.src = 'http://blocked.invalid/x.png?s=' + n; document.body.appendChild(i); }
  body.setAttribute(${JSON.stringify(attrs.ds)}, 'DS-S' + n);
  body.setAttribute(${JSON.stringify(attrs.state)}, 'default');
  document.getElementById('storybook-root').textContent = 'story ' + n;
  body.className = 'sb-show-main';
}, 120 - n * 8);
</script></body></html>
`;

async function main() {
  const playwright = available('playwright');
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-LAY-10 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-render-workers browser cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    reached();
    return;
  }
  const spy = instrument();
  try {
    const root = tmp('ui-render-workers-browser');
    const ids = Array.from({ length: COUNT }, (_, n) => `s--${n}`);

    // ---- the web renderer (UI-WEB-132, UI-LAY-10): story(), storyParams() and sample() on concurrent pages --------------------------
    const web = path.join(root, 'web-sb');
    const webAttrs = { root: 'data-ds', ds: 'data-ui-web-ds', state: 'data-ui-web-state' };
    put(web, 'iframe.html', storyPage(webAttrs, false));
    for (let n = 0; n < COUNT; n++) put(root, `samples/s${n}.html`, `<!doctype html><body style="margin:0"><div data-ds="DS-S${n}@1" style="width:30px;height:20px;background:rgb(${n * 20},${255 - n * 20},90)"></div></body>`);
    const webRun = async (workers) => {
      spy.reset();
      const r = await webRenderer.create({ viewport: VIEWPORT, storybookDir: web, workers });
      try {
        const calls = ids.flatMap((id, n) => [
          async () => { const s = await r.story(id); return `story ${id} ${s.ds} ${s.state} ${s.png === null ? null : sha(s.png)}`; },
          async () => `params ${id} ${JSON.stringify(await r.storyParams(id))}`,
          async () => { const png = await r.sample(path.join(root, 'samples', `s${n}.html`), `DS-S${n}`); return `sample ${n} ${png === null ? null : sha(png)}`; },
        ]);
        const out = await Promise.all(calls.map((c) => c()));
        return { out, made: spy.seen.made, peak: spy.seen.peak, servers: spy.seen.servers };
      } finally {
        await r.close();
      }
    };
    const web1 = await webRun(1);
    const web4 = await webRun(4);
    eq('UI-WEB-132 UI-LAY-9 the real web renderer with 4 workers gives, call by call, what it gives with 1 (36 concurrent calls: story, storyParams, sample)', JSON.stringify(web1.out), JSON.stringify(web4.out));
    check('UI-WEB-132 the calls are real: every story has its ds, its state and an image', web4.out.filter((l) => l.startsWith('story ')).every((l, n) => l.startsWith(`story s--${n} DS-S${n} default `) && !l.endsWith(' null')), JSON.stringify(web4.out.slice(0, 3)));
    eq('UI-LAY-10 the web renderer with 1 worker has one browser context and the one with 4 has four, not more, not one page shared', JSON.stringify([1, 4]), JSON.stringify([web1.made, web4.made]));
    eq('UI-LAY-10 the contexts of the web renderer are never more alive than the workers', JSON.stringify([1, 4]), JSON.stringify([web1.peak, web4.peak]));
    eq('UI-LAY-8 the first calls race for the static server of the web renderer and it is started once', JSON.stringify([1, 1]), JSON.stringify([web1.servers, web4.servers]));

    // ---- the React Native renderer (UI-RN-72) ----------------------------------------------------------------------------------
    const rn = path.join(root, 'rn-sb');
    const rnRoot = path.join(root, 'rn-root');
    put(rn, 'iframe.html', storyPage({ root: 'data-testid', ds: 'data-ui-rn-ds', state: 'data-ui-rn-state' }, false));
    const entries = {};
    for (let n = 0; n < COUNT; n++) {
      entries[`s--${n}`] = { type: 'story', id: `s--${n}`, name: `S${n}`, importPath: `./src/s${n}.stories.tsx` };
      // a sample is the story of the generated file named after the sample's path; the page reads its number after the last `--`
      entries[`sample--${n}`] = { type: 'story', id: `sample--${n}`, name: `src/ui/s${n}.sample.tsx`, importPath: './.ui-rn-samples/samples.stories.tsx' };
    }
    put(rn, 'index.json', { v: 5, entries });
    const rnRun = async (workers) => {
      spy.reset();
      const r = await rnRenderer.create({ viewport: VIEWPORT, storybookDir: rn, root: rnRoot, workers });
      try {
        const calls = ids.flatMap((id, n) => [
          async () => { const s = await r.story(id); return `story ${id} ${s.ds} ${s.state} ${s.png === null ? null : sha(s.png)}`; },
          async () => { const png = await r.sample(path.join(rnRoot, 'src', 'ui', `s${n}.sample.tsx`), `DS-S${n}`); return `sample ${n} ${png === null ? null : sha(png)}`; },
        ]);
        const out = await Promise.all(calls.map((c) => c()));
        return { out, made: spy.seen.made, peak: spy.seen.peak, servers: spy.seen.servers };
      } finally {
        await r.close();
      }
    };
    const rn1 = await rnRun(1);
    const rn4 = await rnRun(4);
    eq('UI-RN-72 UI-LAY-9 the real React Native renderer with 4 workers gives, call by call, what it gives with 1 (24 concurrent calls: story, sample)', JSON.stringify(rn1.out), JSON.stringify(rn4.out));
    check('UI-RN-72 the calls are real: every sample has an image and every story its ds and state', rn4.out.every((l) => !l.endsWith(' null')) && rn4.out[0].startsWith('story s--0 DS-S0 default '), JSON.stringify(rn4.out.slice(0, 2)));
    eq('UI-LAY-10 the React Native renderer has as many contexts as workers, one server, never more contexts alive than workers', JSON.stringify([1, 4, 1, 1, 1, 4]), JSON.stringify([rn1.made, rn4.made, rn1.servers, rn4.servers, rn1.peak, rn4.peak]));

    // ---- the driver of the accessibility gate (UI-WA-53, UI-WA-27) ----------------------------------------------------------------
    const drv = path.join(root, 'driver-sb');
    put(drv, 'iframe.html', storyPage(webAttrs, true));
    const profile = { name: 'ui-web-a11y', rootAttr: 'data-ds', storyAttrs: { ds: 'data-ui-web-ds', state: 'data-ui-web-state' } };
    put(root, 'app/screen.html', '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Screen</title></head><body><main><h1>Screen</h1><button type="button">Save</button></main></body></html>');
    const app = await browserLib.serveStatic(path.join(root, 'app'));
    const signature = (r) => (r === null ? 'null' : JSON.stringify([r.violations, r.keyboard.unreachable, r.keyboard.notVisible, r.keyboard.trap, r.keyboard.cutOff]));
    const driverRun = async (workers) => {
      spy.reset();
      const d = await a11yCore.createDriver(profile, { viewport: VIEWPORT, storybookDir: drv, appOrigin: new URL(app.url).origin, workers });
      try {
        const out = await runPool(COUNT, workers, async (i, worker) => {
          const params = await d.openStory(ids[i], worker);
          return `${ids[i]} ${JSON.stringify(params)} ${signature(await d.checkStory(params.ds, worker))}`;
        });
        const afterStories = spy.seen.live;
        // Eight screen states, whatever the workers. Every worker takes some: its story page goes, the state gets a fresh context, so the pages alive stay at the workers.
        const screens = await runPool(8, workers, async (i, worker) => {
          const r = await d.checkScreen(app.url, { id: `screen${i}`, screen: `screen${i}`, state: null, path: '/screen.html', steps: [], setup: null, dialog: undefined, allowEmpty: false }, worker);
          return r.failed !== undefined ? `failed ${r.failed}` : signature(r);
        });
        const blocked = d.takeBlocked().map((b) => `${b.url.replace(/^http:\/\/blocked\.invalid\/x\.png\?s=/, 's=')} ${b.where}`).sort();
        return { out, screens, blocked, afterStories, made: spy.seen.made, peak: spy.seen.peak, servers: spy.seen.servers };
      } finally {
        await d.close();
      }
    };
    const d1 = await driverRun(1);
    const d4 = await driverRun(4);
    eq('UI-WA-53 UI-LAY-9 the real driver with 4 workers gives, story by story, the results of the serial driver (12 stories on 4 pages)', JSON.stringify(d1.out), JSON.stringify(d4.out));
    check('UI-WA-53 the stories are real: each has its ds and state', d4.out.every((l, n) => l.startsWith(`s--${n} {"ds":"DS-S${n}","state":"default"} `)), JSON.stringify(d4.out.slice(0, 2)));
    eq('UI-WA-27 UI-WA-53 the screen states of 4 workers give the results of the serial driver', JSON.stringify(d1.screens), JSON.stringify(d4.screens));
    eq('UI-WA-24 UI-WA-53 each blocked request carries the label of the story page that made it, whichever worker ran it (the six even stories)', JSON.stringify(Array.from({ length: COUNT / 2 }, (_, k) => `s=${k * 2} DS-S${k * 2} default`).sort()), JSON.stringify(d4.blocked));
    eq('UI-WA-24 the blocked requests of the serial driver are the same lines', JSON.stringify(d1.blocked), JSON.stringify(d4.blocked));
    eq('UI-LAY-10 the driver has as many story pages as workers once the stories are done (1 and 4), one static server', JSON.stringify([1, 4, 1, 1]), JSON.stringify([d1.afterStories, d4.afterStories, d1.servers, d4.servers]));
    check('UI-LAY-10 UI-WA-27 a worker that takes a screen state gives up its story page: the contexts alive never exceed the workers (4), each state still in a context of its own', d4.peak <= 4 && d1.peak <= 1 && d4.made >= 4 + 8, JSON.stringify({ peak4: d4.peak, peak1: d1.peak, made4: d4.made }));
    await app.close();
  } finally {
    spy.restore();
  }
  finish('the real pages used at once: the web renderer, the React Native renderer and the accessibility driver, each with 4 workers on 12 concurrent stories, give the results of 1 worker call by call, with as many browser contexts as workers, one static server, and a screen state that never raises the pages alive above the workers');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
