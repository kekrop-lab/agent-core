// tests/lib/ui-web-screen-baselines-browser-cases.cjs — the cases of tests/ui-web-screen-baselines-browser.test.sh (Task #1266; facts UI-WEB-282,
// UI-WEB-281, UI-WEB-283; and, with Task #1292, UI-WEB-306 to UI-WEB-308, UI-WEB-311, UI-WEB-314: the snapshot of the blocks of a page and the sample read alone in a window): the REAL renderer of stack/ui-web with a REAL Chromium shoots the state story of a screen and of a layout in a window of a
// given width, whole page, from the top to the end of the document. The pages are synthetic static pages that stand for a built Storybook: a page
// whose content reflows below 600 px (two columns above, one tall column below), so the image at 390 px is narrower and taller than the one at
// 1280 px, and a page that is no screen story. The Storybook build is NOT run here. Elements are neutral.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright installs them). Without them it prints a SKIP line and exits 0,
// unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.
// Node core only apart from Playwright.

'use strict';

const path = require('path');
const { check, eq, tmp, put, finish, reached } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const renderer = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));
const png = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const drift = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-sample-drift.cjs'));

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
body { margin: 0; }
.cols { display: flex; flex-wrap: wrap; }
.cell { box-sizing: border-box; width: 50%; height: 300px; background: #3366cc; border: 1px solid #fff; }
@media (max-width: 599px) { .cell { width: 100%; } }
.wide { width: 100vw; height: 20px; background: #cc3333; }
</style></head><body>
<div id="storybook-root"></div>
<script>
var id = new URLSearchParams(location.search).get('id');
var body = document.body;
var cells = '<div class="cols"><div class="cell"></div><div class="cell"></div><div class="cell"></div><div class="cell"></div></div>';
var layout = '<div style="display:flex"><aside data-ds="DS-NAV@1" style="width:200px;height:50px">nav</aside><div style="flex:1"><div style="width:600px;margin:0 auto">'
  + '<section data-ds="DS-HEAD@1" style="height:20px">head</section><div><div data-ds="DS-ROW@1" style="height:10px"></div><div data-ds="DS-ROW@1" style="height:10px"></div><div data-ds="DS-ROW@1" style="height:10px"></div></div>'
  + '</div></div></div>';
// UI-WEB-375: the same page with the placement of the screens marked: the sidebar of the layout stands outside the marked element, and the screen renders
// an instance of that same block (DS-NAV) inside it, after its own content.
var outlet = '<div style="display:flex"><aside data-ds="DS-NAV@1" style="width:200px;height:50px">nav</aside><div data-ds-outlet style="flex:1"><div style="width:600px;margin:0 auto">'
  + '<section data-ds="DS-HEAD@1" style="height:20px">head</section><div data-ds="DS-NAV@1" style="height:10px"></div>'
  + '</div></div></div>';
// UI-WEB-376: the listed block of the layout (DS-NAV) wraps the marked element: it is removed, the screen's blocks inside the marked element stay.
var shell = '<div style="display:flex"><div data-ds="DS-NAV@1" style="display:flex;width:1280px"><div data-ds-outlet style="width:600px;margin:0 auto">'
  + '<section data-ds="DS-HEAD@1" style="height:20px">head</section><section data-ds="DS-LIST@1" style="height:10px"></section></div></div></div>';
var STORIES = {
  'shell--default': ['screen', 'src/app/shell', 'default', shell],
  'outlet--default': ['screen', 'src/app/outlet', 'default', outlet],
  'blocks--default': ['screen', 'src/app/blocks', 'default', layout],
  'home--default': ['screen', 'src/app/home', 'default', cells],
  'main--default': ['screen', 'src/app/layouts/main', 'default', cells],
  'home--stateless': ['screen', 'src/app/home', '', cells],
  'probe--width': ['ds', 'DS-WIDE', 'default', '<div data-ds="DS-WIDE@1" class="wide"></div>'],
  'plain--story': ['', '', '', cells],
};
var s = STORIES[id];
if (s) {
  if (s[0] === 'ds') body.setAttribute('data-ui-web-ds', s[1]);
  if (s[0] === 'screen') body.setAttribute('data-ui-web-screen', s[1]);
  if (s[2]) body.setAttribute('data-ui-web-state', s[2]);
  document.getElementById('storybook-root').innerHTML = s[3];
  body.className = 'sb-show-main';
} else { body.className = 'sb-show-errordisplay'; }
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
      process.stderr.write('FAIL [UI-WEB-282 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-web-screen-baselines cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    // A skip is a deliberate end without the summary: lift the guard.
    reached();
    return;
  }

  const root = tmp('ui-web-screen-baselines');
  const sb = path.join(root, 'storybook-static');
  put(sb, 'iframe.html', PAGE);
  const r = await renderer.create({ viewport: { width: 800, height: 200 }, storybookDir: sb, workers: 2 });
  const size = (buf) => { const d = png.decode(buf); return `${d.width}x${d.height}`; };
  try {
    const wide = await r.screenStory('home--default', 1280);
    eq('UI-WEB-282 the screen story gives its parameters', 'null src/app/home default', `${wide.ds} ${wide.screen} ${wide.state}`);
    // 4 cells of 50% of 1280 px, two rows of 300 px each: the page is 600 px high, more than the 200 px of the window: the whole page, not the window
    eq('UI-WEB-282 the image is the whole page at the width asked: 1280 px wide, from the top to the end of the document (two rows of 300 px)', '1280x600', size(wide.png));
    const narrow = await r.screenStory('home--default', 390);
    eq('UI-WEB-282 UI-WEB-281 at 390 px the page reflows to one column: 390 px wide and four rows of 300 px high', '390x1200', size(narrow.png));
    check('UI-WEB-282 the two widths are two different images', !wide.png.equals(narrow.png));
    const again = await r.screenStory('home--default', 1280);
    check('UI-WEB-282 the same width twice is the same image', again.png.equals(wide.png));
    check('UI-WEB-275 UI-WEB-282 the snapshot of the geometry rules is read from the page at that width', wide.geometry !== null && Array.isArray(wide.geometry.instances));
    const layout = await r.screenStory('main--default', 390);
    eq('UI-WEB-282 a layout story is shot the same way, the entity being the path of the layout', 'src/app/layouts/main 390x1200', `${layout.screen} ${size(layout.png)}`);

    // UI-WEB-306..308, UI-WEB-311, UI-WEB-314: the blocks of a story and of its sample, read in a real browser. The story has a sidebar block of its layout
    // (outermost, in a flex row of its own) and a content area 1080 px wide at a window of 1280 px, the page container in it is 600 px wide and centred.
    const blocks = await r.screenStory('blocks--default', 1280);
    const removed = new Set(['DS-NAV']);
    const story = drift.describe(blocks.geometry, removed, 1280, true);
    eq('UI-WEB-308 UI-WEB-307 the container is the parent of the first block that remains and its x is from the content area: (1080 - 600) / 2', 'x=240 width=600', story.container.value);
    eq('UI-WEB-308 UI-WEB-311 the blocks of the layout are removed and the run of three rows is one', 'DS-HEAD,DS-ROW', story.blocks.value);
    eq('UI-WEB-310 the top-level blocks of the story are one column', 'count=1 left=240', story.columns.value);
    eq('UI-WEB-306 UI-WEB-307 the window of the sample is the width of the content area of the story, 1280 - 200', 1080, drift.windowWidth(blocks.geometry, removed, 1280));
    eq('UI-WEB-308 without the removal the sidebar is the first top-level block', 'DS-NAV,DS-HEAD,DS-ROW', drift.describe(blocks.geometry, new Set(), 1280, true).blocks.value);
    eq('UI-WEB-314 a page that fits its window does not overflow', 'no', story.overflow.value);
    // UI-WEB-375: the snapshot tells which blocks lie inside the marked element; only the block of the layout outside it is removed.
    const marked = await r.screenStory('outlet--default', 1280);
    eq('UI-WEB-375 UI-WEB-308 a listed block inside the data-ds-outlet element is kept, the same block outside it is removed', 'DS-HEAD,DS-NAV', drift.describe(marked.geometry, removed, 1280, true).blocks.value);
    const shelled = drift.describe((await r.screenStory('shell--default', 1280)).geometry, removed, 1280, true);
    eq('UI-WEB-376 UI-WEB-308 a listed block that contains the outlet is removed and the blocks inside the outlet are kept as top-level blocks, their container being the marked element (x 340, width 600)', 'DS-HEAD,DS-LIST|x=340 width=600', `${shelled.blocks.value}|${shelled.container.value}`);
    eq('UI-WEB-308 UI-WEB-375 a page with no data-ds-outlet element removes every listed block wherever it stands', 'DS-HEAD,DS-ROW', drift.describe(blocks.geometry, removed, 1280, true).blocks.value);
    const sampleFile = path.join(root, 'sample.html');
    put(root, 'sample.html', '<!doctype html><html><body style="margin:0"><div style="width:600px;margin:0 auto"><section data-ds="DS-HEAD@1" style="height:20px">head</section><div><div data-ds="DS-ROW@1" style="height:10px"></div><div data-ds="DS-ROW@1" style="height:10px"></div></div></div></body></html>');
    const sample = await r.sampleSnapshot(sampleFile, 1080);
    eq('UI-WEB-306 UI-WEB-315 the sample alone in a window as wide as that content area agrees with the story in every fact', '[]', JSON.stringify(drift.judge({ sample, story: blocks.geometry, removed, width: 1280, narrowest: true })));
    const cramped = await r.sampleSnapshot(sampleFile, 300);
    eq('UI-WEB-314 a sample wider than its window scrolls horizontally', 'yes', drift.describe(cramped, new Set(), 300, false).overflow.value);
    const after = await r.story('probe--width');
    eq('UI-WEB-306 after the sample the window of the next call is the viewport again (800 px wide)', 800, png.decode(after.png).width);
    let failure = null;
    try { await r.sampleSnapshot(path.join(root, 'missing.html'), 600); } catch (e) { failure = e.reason; }
    eq('UI-WEB-316 a sample that cannot be loaded is an error with the reason unreadable', 'unreadable', failure);

    // The page goes back to the viewport: the next story on the pool is shot in the window of the viewport, not in the last width
    const probe = await r.story('probe--width');
    eq('UI-WEB-282 after a story at another width the window of the next call is the viewport again (800 px wide)', 800, png.decode(probe.png).width);

    const stateless = await r.screenStory('home--stateless', 390);
    eq('UI-WEB-282 a story with no state is no state story: no image and no geometry', 'null null', `${stateless.png} ${stateless.geometry}`);
    const element = await r.screenStory('probe--width', 390);
    eq('UI-WEB-282 an element story (ds) is no screen story: no image', null, element.png);
    const plain = await r.screenStory('plain--story', 390);
    eq('UI-WEB-282 a story that names no screen has no image', null, plain.png);

    // Both pages of the pool serve calls at once, each in its own window width
    const [a, b] = await Promise.all([r.screenStory('home--default', 1280), r.screenStory('home--default', 390)]);
    eq('UI-WEB-282 two calls at once on two pages are each in the window they asked for', '1280x600 390x1200', `${size(a.png)} ${size(b.png)}`);

    // The cost (UI-WEB-289), printed and never judged: 20 state stories at two widths, as `compare` renders them on a pool of 4 pages (the default
    // UI_RENDER_WORKERS), and the lookup of the parameters of the same stories, which a merge request run reads for every story of the build.
    const ids = ['home--default', 'main--default'];
    const jobs = [];
    for (let i = 0; i < 10; i++) for (const id of ids) for (const width of [1280, 390]) jobs.push([id, width]);
    const pooled = await renderer.create({ viewport: { width: 1280, height: 800 }, storybookDir: sb, workers: 4 });
    try {
      let started = Date.now();
      await Promise.all(ids.map((id) => pooled.storyParams(id)));
      const warm = Date.now() - started;
      started = Date.now();
      await Promise.all(jobs.map(([id, width]) => pooled.screenStory(id, width)));
      const took = Date.now() - started;
      process.stdout.write(`ui-web-screen-baselines: cost ${jobs.length} screen images (${jobs.length / 2} state stories at 2 widths) in ${took} ms, ${(took / jobs.length).toFixed(1)} ms per image on 4 pages; first lookup ${warm} ms\n`);
    } finally {
      await pooled.close();
    }
  } finally {
    await r.close();
  }
  finish('the real renderer shoots the state story of a screen and of a layout in a window of the width asked, whole page, restores the viewport for the next call and gives no image for a story that is no screen state story');
}

main().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
