// tests/lib/ui-web-geometry-browser-cases.cjs — the cases of tests/ui-web-geometry-browser.test.sh (Task #1264; facts UI-WEB-275, UI-WEB-277 to
// UI-WEB-280): the REAL renderer of stack/ui-web with a REAL Chromium reads the page of a story into the snapshot of the geometry rules
// (tooling/ui-web-geometry.cjs), and the rule `row-end-slot` judges it. The pages are synthetic static pages that stand for a built Storybook:
// a list of sibling rows whose end slot follows its label (ragged), a list whose end slots start in one column, a list whose end slots end
// in one column, the same ragged list as a screen story, and the shapes of UI-WEB-278 (a slot with no box, a slot inside a nested element,
// a marker that is not on the first element). Elements are neutral. Last, the cost of the snapshot on a page of many rows is printed.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright installs them). Without them it prints a SKIP line and exits 0,
// unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.
// Node core only apart from Playwright.

'use strict';

const path = require('path');
const { check, eq, tmp, put, finish, reached } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const renderer = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));
const geometry = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-geometry.cjs'));

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// The rows of a list. Each row is `<div data-ds="DS-ROW@1" class="row"><span class="label">label</span><span data-ds-end class="end">value</span></div>`.
// `ragged`: the end slot follows its label (inline, the label has its own width); `left`: the end slot starts at 150 px whatever the label;
// `right`: the end slot ends at 300 px (a row of 300 px, the slot pushed to its end, the slot with its own width).
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
body { margin: 0; font: 14px monospace; }
.list { width: 300px; }
.row { display: flex; height: 20px; }
.ragged .label { margin-right: 4px; }
.left .end { position: absolute; left: 150px; }
.right .row { justify-content: space-between; }
.hidden-slot .end { display: none; }
.label { display: inline-block; }
</style></head><body>
<div id="storybook-root"></div>
<script>
var id = new URLSearchParams(location.search).get('id');
var body = document.body;
var LABELS = ['a', 'bbbbbb', 'cc'];
function row(label, slot) { return '<div data-ds="DS-ROW@1" class="row"><span class="label">' + label + '</span>' + slot + '</div>'; }
function list(kind, slot) { return '<div data-ds="DS-LIST@1" class="list ' + kind + '">' + LABELS.map(function (l) { return row(l, slot); }).join('') + '</div>'; }
var END = '<span data-ds-end class="end">v</span>';
var STORIES = {
  'list--ragged': ['ds', 'default', list('ragged', END)],
  'list--left': ['ds', 'default', list('left', END)],
  'list--right': ['ds', 'default', list('right', END)],
  'list--hidden': ['ds', 'default', list('hidden-slot', END)],
  'list--unmarked': ['ds', 'default', list('ragged', '<span class="end">v</span>')],
  // The marker is on the second element; the first element in document order that carries it is the slot, whatever its content.
  'list--first': ['ds', 'default', '<div data-ds="DS-LIST@1" class="list ragged">' + LABELS.map(function (l, i) { return '<div data-ds="DS-ROW@1" class="row"><span class="label">' + l + '</span><span class="end">x</span><span data-ds-end class="end">' + (i === 0 ? 'first' : 'v') + '</span><span data-ds-end class="end">second</span></div>'; }).join('') + '</div>'],
  // A marked element inside another tagged element is not the end slot of the outer instance.
  'list--nested': ['ds', 'default', '<div data-ds="DS-LIST@1" class="list ragged">' + LABELS.map(function (l) { return '<div data-ds="DS-ROW@1" class="row"><span class="label">' + l + '</span><span data-ds="DS-CHIP@1"><span data-ds-end class="end">v</span></span></div>'; }).join('') + '</div>'],
  // The same ragged list in two parents: each is judged in itself.
  'list--parents': ['ds', 'default', list('ragged', END) + '<div data-ds="DS-LIST@1" class="list ragged">' + row('zz', END) + '</div>'],
  'screen--ragged': ['screen', 'default', '<main>' + list('ragged', END) + '</main>'],
  'screen--late': ['screen', 'default', ''],
  'plain--story': ['', '', list('ragged', END)],
  'list--noroot': ['ds', 'default', '<p>nothing tagged</p>'],
};
var s = STORIES[id];
if (s) {
  if (s[0] === 'ds') { body.setAttribute('data-ui-web-ds', 'DS-LIST'); body.setAttribute('data-ui-web-state', s[1]); }
  if (s[0] === 'screen') { body.setAttribute('data-ui-web-screen', 'src/app/home'); body.setAttribute('data-ui-web-state', s[1]); }
  document.getElementById('storybook-root').innerHTML = s[2] || '<p>x</p>';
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
      process.stderr.write('FAIL [UI-WEB-275 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-web-geometry cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    // A skip is a deliberate end without the summary: lift the guard.
    reached();
    return;
  }

  const root = tmp('ui-web-geometry');
  const sb = path.join(root, 'storybook-static');
  put(sb, 'iframe.html', PAGE);
  const r = await renderer.create({ viewport: { width: 400, height: 200 }, storybookDir: sb });
  const details = (snapshot) => geometry.judge(snapshot).map((v) => `${v.rule} ${v.detail}`);
  try {
    const ragged = await r.story('list--ragged');
    check('UI-WEB-275 story() returns the snapshot of the page of an element story', ragged.geometry !== null && ragged.geometry.instances.length === 4, JSON.stringify(ragged.geometry));
    const rows = ragged.geometry.instances.filter((i) => i.id === 'DS-ROW@1');
    eq('UI-WEB-278 every row marks its end slot, and the rows of one list have one parent', '3 1', `${rows.filter((i) => i.end !== null).length} ${new Set(rows.map((i) => i.parent)).size}`);
    const lefts = rows.map((i) => i.end.left);
    // The labels are 1, 6 and 2 characters of a monospace font, so the slots start at three different x; the slots are as wide as one character.
    check('UI-WEB-279 a list whose end slots follow their labels is ragged: three different left edges and three different right edges', new Set(lefts).size === 3 && new Set(rows.map((i) => i.end.right)).size === 3, JSON.stringify(rows));
    const found = details(ragged.geometry);
    check('UI-WEB-279 UI-WEB-280 the ragged list is one violation of row-end-slot naming the element without its version', found.length === 1 && /^row-end-slot DS-ROW group=1 left=[\d.]+,[\d.]+,[\d.]+ right=[\d.]+,[\d.]+,[\d.]+$/.test(found[0]), found.join(' | '));

    eq('UI-WEB-279 a list whose end slots start in one column passes (left edges equal, right edges as they are)', 0, details((await r.story('list--left')).geometry).length);
    eq('UI-WEB-279 a list whose end slots end in one column passes (right edges equal)', 0, details((await r.story('list--right')).geometry).length);
    const right = (await r.story('list--right')).geometry.instances.filter((i) => i.id === 'DS-ROW@1').map((i) => i.end.right);
    eq('UI-WEB-279 the right edges of the passing list are the right edge of the row: x from the left edge of the page', '300,300,300', right.join(','));

    const hidden = (await r.story('list--hidden')).geometry;
    eq('UI-WEB-278 an end slot with no box (display: none) marks no end slot', 0, hidden.instances.filter((i) => i.id === 'DS-ROW@1' && i.end !== null).length);
    eq('UI-WEB-279 an element that marks no end slot is never judged', 0, details(hidden).length);
    const unmarked = (await r.story('list--unmarked')).geometry;
    eq('UI-WEB-278 a row with no data-ds-end marks no end slot, and the ragged shape of the list is not judged', '0 0', `${unmarked.instances.filter((i) => i.end !== null).length} ${details(unmarked).length}`);

    // UI-WEB-278: the first marked element in document order is the slot. The first row's slot is the text "first", wider than the others, and its
    // left edge is the third element's; the unmarked `x` before it and the marked `second` after it are not the slot.
    const first = (await r.story('list--first')).geometry.instances.filter((i) => i.id === 'DS-ROW@1');
    check('UI-WEB-278 the end slot is the first marked element: the same left edge for each row (label width + 1 character), not that of the later one', first.every((i) => i.end !== null) && first[0].end.right - first[0].end.left > first[1].end.right - first[1].end.left, JSON.stringify(first));
    const nested = (await r.story('list--nested')).geometry;
    eq('UI-WEB-278 a marked element inside another tagged element is not the end slot of the outer instance', '0', String(nested.instances.filter((i) => i.id === 'DS-ROW@1' && i.end !== null).length));
    eq('UI-WEB-278 it is the end slot of the inner one', 3, nested.instances.filter((i) => i.id === 'DS-CHIP@1' && i.end !== null).length);

    const parents = (await r.story('list--parents')).geometry;
    const parentOf = parents.instances.filter((i) => i.id === 'DS-ROW@1').map((i) => i.parent);
    eq('UI-WEB-279 the rows of the second list have a parent of their own', 2, new Set(parentOf).size);
    eq('UI-WEB-279 the ragged first list is a violation, the one row of the second list is a group of one', 1, details(parents).length);

    // UI-WEB-275: a screen story is read on its settled page too, with no image
    const screen = await r.story('screen--ragged');
    eq('UI-WEB-275 UI-BRD-29 a screen story carries its snapshot and no image', 'null src/app/home default null 1', `${screen.ds} ${screen.screen} ${screen.state} ${screen.png} ${details(screen.geometry).length}`);
    eq('UI-WEB-275 a story with no state is not judged', null, (await r.story('plain--story')).geometry);
    const noRoot = await r.story('list--noroot');
    eq('UI-WEB-275 a story whose root is absent (NO-ROOT) is not judged', null, noRoot.geometry);

    // UI-WEB-275: the release run reads the stories it has not rendered with storyParams, which then settles the page of a state story
    const params = await r.storyParams('list--ragged', { geometry: true });
    eq('UI-WEB-275 storyParams with geometry returns the parameters and the snapshot of the same page', `DS-LIST default ${found.join('')}`, `${params.ds} ${params.state} ${details(params.geometry).join('')}`);
    const screenParams = await r.storyParams('screen--ragged', { geometry: true });
    eq('UI-WEB-275 storyParams with geometry of a screen story judges its page', 1, details(screenParams.geometry).length);
    eq('UI-WEB-275 storyParams with geometry of a story that is no state story has no geometry', null, (await r.storyParams('plain--story', { geometry: true })).geometry);
    eq('UI-WEB-275 storyParams with no option is the three parameters only, as before', '{"ds":"DS-LIST","screen":null,"state":"default"}', JSON.stringify(await r.storyParams('list--ragged')));
  } finally {
    await r.close();
  }

  // The cost of the rules per page, for the CI log (UI-WEB-275): the snapshot read in the page and the judgement, on a page of many sibling
  // rows (the extra work of a story the run renders anyway). A warm-up first.
  const browser = await playwright.chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 200 } });
    const ROWS = 500;
    await page.setContent(`<style>.row{display:flex;height:20px}</style><div>${Array.from({ length: ROWS }, (_, i) => `<div data-ds="DS-ROW@1" class="row"><span>${'x'.repeat(1 + (i % 7))}</span><span data-ds-end>v</span></div>`).join('')}</div>`);
    await page.evaluate(geometry.snapshotInPage);
    const REPEATS = 20;
    let snapshot = null;
    const t0 = process.hrtime.bigint();
    for (let n = 0; n < REPEATS; n++) snapshot = await page.evaluate(geometry.snapshotInPage);
    const t1 = process.hrtime.bigint();
    for (let n = 0; n < REPEATS; n++) geometry.judge(snapshot);
    const t2 = process.hrtime.bigint();
    process.stdout.write(`TIMING geometry: ${(Number(t1 - t0) / 1e6 / REPEATS).toFixed(2)} ms per page to read the snapshot of ${ROWS} rows, ${(Number(t2 - t1) / 1e6 / REPEATS).toFixed(3)} ms to judge it\n`);
    check('UI-WEB-275 the page of many rows is read in full', snapshot.instances.length === ROWS, String(snapshot.instances.length));
  } finally {
    await browser.close();
  }

  // UI-WEB-378, UI-WEB-379: the boxes of the drift part for an element with no box of its own (`display: contents`), in a real Chromium. Pages are
  // static; the numbers follow from the margins and widths written in them (the page is read from the left edge of the page, no scroll).
  const drifted = await playwright.chromium.launch({ headless: true });
  try {
    const page = await drifted.newPage({ viewport: { width: 400, height: 200 } });
    const read = async (body) => {
      await page.setContent(`<style>body{margin:0}</style>${body}`);
      return JSON.parse((await page.evaluate(geometry.snapshotInPage)).drift);
    };
    const flat = (box) => (box === null ? null : `${box.left},${box.width}`);
    // a block with display: contents: its box is the union of its children, one of which is itself display: contents (the recursion)
    const block = await read('<div style="padding-left:20px"><div data-ds="DS-A@1" style="display:contents"><div style="margin-left:30px;width:100px;height:10px"></div><div style="display:contents"><div style="margin-left:10px;width:200px;height:10px"></div></div></div></div>');
    eq('UI-WEB-378 UI-WEB-310 the box of a block with display: contents is the union of the border boxes of its rendered descendants, those of a nested display: contents one included: left 30, width 200 (not the first child: 50, 100)', '30,200', `${block.blocks[0].left},${block.blocks[0].width}`);
    const sampleDrift = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-sample-drift.cjs'));
    eq('UI-WEB-378 UI-WEB-310 the left edge of that block is its column, measured from the left edge of the window as of a block that has its own box', 'count=1 left=30', sampleDrift.describe({ drift: JSON.stringify(block) }, new Set(), 400, false).columns.value);
    // the container with display: contents: its box is the union of its blocks, and the content area is its parent
    const container = await read('<main style="margin-left:10px;width:300px"><section style="display:contents"><div data-ds="DS-A@1" style="margin-left:40px;width:100px;height:10px"></div><div data-ds="DS-B@1" style="margin-left:60px;width:200px;height:10px"></div></section></main>');
    eq('UI-WEB-378 UI-WEB-309 the container with display: contents is the union of its blocks (left 50, width 220), not x=0 width=0', '50,220', flat(container.blocks[0].box.container));
    eq('UI-WEB-307 the content area is the parent of that container, a box of its own', '10,300', flat(container.blocks[0].box.area));
    // the content area with display: contents: the union of its children, the container among them
    const area = await read('<div style="display:contents"><div style="margin-left:25px;width:100px"><div data-ds="DS-A@1" style="height:10px"></div></div><div style="margin-left:5px;width:300px;height:5px"></div></div>');
    eq('UI-WEB-378 UI-WEB-307 the content area with display: contents is the union of its children (left 5, width 300)', '5,300', flat(area.blocks[0].box.area));
    eq('UI-WEB-378 UI-WEB-309 the container of that page is a box of its own', '25,100', flat(area.blocks[0].box.container));
    // no box and no rendered descendant: never measured as 0
    const ghost = await read('<div data-ds="DS-A@1" style="margin-left:15px;width:50px;height:10px"></div><div data-ds="DS-G@1" style="display:contents"></div><div data-ds="DS-H@1" style="display:contents"><span style="display:none"></span></div>');
    eq('UI-WEB-379 a block with display: contents and no rendered descendant (or only display: none ones) has no box, and is still a block of the page', 'DS-A@1,DS-G@1,DS-H@1 15,50 null,null null,null', `${ghost.blocks.map((b) => b.id).join(',')} ${ghost.blocks.map((b) => `${b.left},${b.width}`).slice(0, 1)} ${ghost.blocks.slice(1).map((b) => `${b.left},${b.width}`).join(' ')}`);
    eq('UI-WEB-379 UI-WEB-310 those blocks give no left edge: one column, the block that has a box', 'count=1 left=15', sampleDrift.describe({ drift: JSON.stringify(ghost) }, new Set(), 400, false).columns.value);
    const noContainer = await read('<div style="display:contents"><div data-ds="DS-G@1" style="display:none"></div></div>');
    eq('UI-WEB-379 UI-WEB-309 a container with display: contents and no rendered descendant has no box: the container is none', 'none', sampleDrift.describe({ drift: JSON.stringify(noContainer) }, new Set(), 400, false).container.value);
  } finally {
    await drifted.close();
  }

  finish('the real renderer reads the page of an element story and of a screen story into the snapshot of the geometry rules in a real Chromium (end slots by data-ds-end, boxes from the left edge of the page, parents, no box, nested instances), and row-end-slot fails a ragged list and passes lists aligned on their left or right edges');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
