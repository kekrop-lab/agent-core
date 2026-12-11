// tests/lib/ui-web-sample-drift-cases.cjs — cases of tests/ui-web-screenshots.test.sh for the finding SAMPLE-DRIFT (facts UI-WEB-305 to UI-WEB-317): the
// sample of a screen state and the story of the same state are compared by structure and geometry. Required by tests/lib/ui-web-screenshots-cases.cjs,
// which owns the summary line: this file only adds its cases to the shared counters. `compare` runs against the browser-free renderer of
// tests/lib/fake-renderer.cjs, whose story files and sample comments carry the geometry snapshots (the real snapshot is read in
// tests/lib/ui-web-screen-baselines-browser-cases.cjs). Entities are neutral. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, put, run } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const drift = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-sample-drift.cjs'));

const SCRIPT = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const FAKE = path.join(__dirname, 'fake-renderer.cjs');
const HOME = 'src/features/profile/screens/home';
const MAIN = 'src/app/layouts/main';
const out = (r) => r.stdout.trim();
const lines = (r) => out(r).split('\n').filter((l) => l !== '');
const driftLines = (r) => lines(r).filter((l) => l.startsWith('SAMPLE-DRIFT '));
const component = (selector) => `import { Component } from '@angular/core';\n@Component({ selector: '${selector}', template: '<span></span>' })\nexport class C {}\n`;

// A snapshot as ui-web-geometry.cjs reads it, from a tree: `tops` are the outermost blocks `{id, left, kids}` (each kid `{id, left, kids}` is nested in the
// one before it, and its parent element is the parent of that block's own); `container` and `area` are the boxes `[left, width]` of the parent element of
// the first top-level block and of the parent of that element (null: none).
function snap({ tops, container, area, scroll = 1280, client = 1280 }) {
  const blocks = [];
  const add = (b, up, parent) => {
    const index = blocks.length;
    blocks.push({ id: b.id, parent, up, left: b.left, width: b.width === undefined ? 100 : b.width, box: null });
    for (const kid of b.kids || []) add(kid, index, index + 1);
    return index;
  };
  const roots = tops.map((t) => ({ index: add(t, -1, t.parent === undefined ? 0 : t.parent), top: t }));
  for (const r of roots) {
    const c = r.top.container || container;
    const a = r.top.area === undefined ? area : r.top.area;
    blocks[r.index].box = { container: { left: c[0], width: c[1] }, area: a === null ? null : { left: a[0], width: a[1] } };
  }
  return { instances: [], drift: JSON.stringify({ blocks, scrollWidth: scroll, clientWidth: client }) };
}
const rows = (n) => Array.from({ length: n }, () => ({ id: 'DS-ROW', left: 232 }));
// The story page of the screen: the blocks of the layout (a sidebar, in a column of its own) come first, then the blocks of the screen in a content area that
// starts at x=200 and is 1000 wide. The sample of the screen is the same blocks alone in a window 1000 wide.
const NAV = { id: 'DS-NAV@2', left: 0, container: [0, 200], area: [0, 1280] };
function storyPage(over) {
  return snap(Object.assign({ tops: [NAV, { id: 'DS-HEAD', left: 232 }, { id: 'DS-LIST', left: 232, kids: rows(3) }], container: [232, 936], area: [200, 1000] }, over));
}
function samplePage(over) {
  return snap(Object.assign({ tops: [{ id: 'DS-HEAD', left: 32 }, { id: 'DS-LIST@1', left: 32, kids: rows(2) }], container: [32, 936], area: [0, 1000], client: 1000, scroll: 1000 }, over));
}

// The project: the screen `home` with the layout `main` (a sidebar block in its slots), its sample and its story; `widths` the screenWidths, `extra` more
// files. The first run writes the proposed baselines, which are adopted, so that the runs that follow report no baseline finding.
function build(widths, { layoutName = 'main', story = {}, sample = samplePage(), samples = {} } = {}) {
  const root = fx.project({ layer: false });
  put(root, '.claude/ui-web.json', { viewport: '640x480', screenWidths: widths });
  put(root, 'src/ui/base/controls/btn/btn.component.ts', component('app-btn'));
  const states = (dir, names) => names.map((n) => ({ name: n, sample: `${dir}/design/samples/${n}.html` }));
  put(root, `${HOME}/design/home.json`, { level: 'screen', route: '/home', layout: layoutName, builtFrom: ['DS-BTN'], states: states(HOME, ['default', 'empty']) });
  put(root, `${HOME}/home.component.ts`, component('app-home'));
  put(root, `${HOME}/design/samples/default.html`, `<p></p><!--drift ${JSON.stringify(sample)}-->`);
  put(root, `${HOME}/design/samples/empty.html`, '<p></p><!--unreadable-->');
  put(root, `${MAIN}/design/main.json`, { level: 'layout', slots: [{ name: 'nav', blocks: ['DS-NAV'] }, { name: 'content', blocks: [] }], states: states(MAIN, ['default']) });
  put(root, `${MAIN}/main.component.ts`, component('app-main'));
  put(root, `${MAIN}/design/samples/default.html`, '<p></p>');
  for (const [rel, text] of Object.entries(samples)) put(root, rel, text);
  const base = (entity) => ({ importPath: `./${entity}/${path.posix.basename(entity)}.stories.tsx`, ds: null, screen: entity, state: 'default', color: '10,20,30' });
  fx.storybook(root, {
    'home--default': Object.assign(base(HOME), { geometry: storyPage() }, story),
    'main--default': Object.assign(base(MAIN), { color: '70,80,90', geometry: storyPage({ tops: [] }) }),
  });
  return root;
}

function compare(root, listed, args, env) {
  fs.rmSync(path.join(root, 'result'), { recursive: true, force: true });
  put(root, 'elements.txt', '');
  put(root, 'screens.txt', `${listed.join('\n')}\n`);
  return run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--screens', path.join(root, 'screens.txt'), '--out', path.join(root, 'result'), '--renderer', FAKE].concat(args || []), { env: Object.assign({}, process.env, env || {}) });
}
const SCREENS = [`layout ${MAIN}`, `screen ${HOME}`];
// Runs the project once, adopts the proposed baselines, and returns the root; `change` then rewrites the story or the sample.
function adopted(root) {
  compare(root, SCREENS);
  for (const entity of [HOME, MAIN]) fx.copyDir(path.join(root, 'result', ...entity.split('/')), path.join(root, ...entity.split('/'), 'design', 'baselines'));
  return root;
}
const storyAt = (root, change) => {
  const file = path.join(root, 'storybook-static', 'home--default.story.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify(Object.assign(data, change)));
};
const line = (state, fact, sample, story) => `SAMPLE-DRIFT ${HOME} ${state} ${fact} sample=${sample} story=${story}`;
// One run of a story whose page is `page`, against the sample `sample`, at the given widths.
function pair(page, { sample, widths = [1280], extra } = {}) {
  const root = adopted(build(widths, { sample }));
  storyAt(root, Object.assign({ geometry: page }, extra || {}));
  return { root, r: compare(root, SCREENS) };
}

// ---- UI-WEB-305, UI-WEB-308, UI-WEB-306, UI-WEB-317: a matching pair gives no finding, the blocks of the layout are removed from the story side ------
{
  const { root, r } = pair(storyPage());
  eq('UI-WEB-305 UI-WEB-308 a matching pair (the story with the sidebar block of its layout, the sample without it) gives no finding and a clean OK line', 'ui-web-screenshots: OK (2 images)', out(r));
  eq('UI-WEB-317 a clean pair is exit 0', 0, r.status);
  const log = path.join(root, 'fake.log');
  compare(root, SCREENS, [], { UI_WEB_FAKE_LOG: log });
  const calls = fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('sampleSnapshot'));
  eq('UI-WEB-306 UI-WEB-305 the sample of the screen state is rendered once at the width, in a window as wide as the content area of the story (1000 px, not 1280), the layout is not judged', 'sampleSnapshot default.html 1000', calls.join('|'));

  // without the removal the sidebar would be the container of the story: a layout that is missing or unreadable keeps every outermost block
  const ghost = adopted(build([1280], { layoutName: 'ghost' }));
  const g = compare(ghost, SCREENS);
  eq('UI-WEB-308 a screen whose layout is missing keeps every outermost block of the story', `${line('default@1280', 'blocks', 'DS-HEAD,DS-LIST,DS-ROW', 'DS-NAV,DS-HEAD,DS-LIST,DS-ROW')}\n${line('default@1280', 'columns', 'count=1 left=32', 'count=2 left=0,232')}\n${line('default@1280', 'container', 'x=32 width=936', 'x=0 width=200')}`.split('\n').sort().join('\n'), driftLines(g).join('\n'));
  eq('UI-WEB-306 a window of the story without a container is the width of the story', true, drift.windowWidth(snap({ tops: [], container: [0, 0], area: null }), new Set(), 390) === 390);
}

// ---- UI-WEB-309: the container alone ---------------------------------------------------------------------------------------------------------
{
  const { r } = pair(storyPage({ container: [232, 900] }));
  eq('UI-WEB-309 UI-WEB-315 a container narrower than the tolerance allows is exactly one finding that names the container and gives both values', line('default@1280', 'container', 'x=32 width=936', 'x=32 width=900'), driftLines(r).join('\n'));
  eq('UI-WEB-317 the finding fails the run: the lines and no OK line', 1, r.status);
  check('UI-WEB-317 no OK line is printed with a finding', !out(r).includes('ui-web-screenshots: OK'));
  eq('UI-WEB-309 the x-offset alone is a difference as well', line('default@1280', 'container', 'x=32 width=936', 'x=50 width=936'), driftLines(pair(storyPage({ container: [250, 936] })).r).join('\n'));
  eq('UI-WEB-313 a width that differs by exactly the tolerance of 4 px is no difference', '', driftLines(pair(storyPage({ container: [236, 940] })).r).join('\n'));
  eq('UI-WEB-313 UI-WEB-309 one more tenth of a px is a difference, written rounded to one decimal place with no trailing .0', line('default@1280', 'container', 'x=32 width=936', 'x=36 width=940.1'), driftLines(pair(storyPage({ container: [236, 940.14] })).r).join('\n'));
  const none = pair(storyPage({ tops: [NAV] }), { sample: samplePage({ tops: [] }) });
  eq('UI-WEB-308 UI-WEB-309 a story with no top-level block left (the layout blocks removed) has no container, as a sample with no block: no finding', '', driftLines(none.r).join('\n'));
  const lone = pair(storyPage({ tops: [NAV] }));
  check('UI-WEB-308 UI-WEB-309 a story with no container against a sample with one: the container is `none`', driftLines(lone.r).includes(line('default@1280', 'container', 'x=32 width=936', 'none')), driftLines(lone.r).join('\n'));
  check('UI-WEB-310 UI-WEB-308 a page with no top-level block is `count=0 left=`', driftLines(lone.r).includes(line('default@1280', 'columns', 'count=1 left=32', 'count=0 left=')), driftLines(lone.r).join('\n'));
  check('UI-WEB-312 UI-WEB-308 a page with no top-level block has an empty list of blocks', driftLines(lone.r).includes(line('default@1280', 'blocks', 'DS-HEAD,DS-LIST,DS-ROW', '')), driftLines(lone.r).join('\n'));
  eq('UI-WEB-307 every x is from the left edge of the content area: the same page shifted by a sidebar of any width is no difference', '', driftLines(pair(storyPage({ tops: [NAV, { id: 'DS-HEAD', left: 532 }, { id: 'DS-LIST', left: 532, kids: rows(3) }], container: [532, 936], area: [500, 1000] })).r).join('\n'));
}

// ---- UI-WEB-310: the columns alone ------------------------------------------------------------------------------------------------------------
{
  const { r } = pair(storyPage({ tops: [NAV, { id: 'DS-HEAD', left: 232 }, { id: 'DS-LIST', left: 632, kids: rows(3) }] }));
  eq('UI-WEB-310 UI-WEB-315 a block at another left edge (two columns against one) is exactly one finding that names the columns', line('default@1280', 'columns', 'count=1 left=32', 'count=2 left=32,432'), driftLines(r).join('\n'));
  eq('UI-WEB-310 UI-WEB-313 left edges within the tolerance stand in one column and a column within the tolerance of its peer is no difference', '', driftLines(pair(storyPage({ tops: [NAV, { id: 'DS-HEAD', left: 232 }, { id: 'DS-LIST', left: 235, kids: rows(3) }] })).r).join('\n'));
  eq('UI-WEB-310 a column that moved by more than the tolerance is a difference with the same count', line('default@1280', 'columns', 'count=1 left=32', 'count=1 left=40'), driftLines(pair(storyPage({ tops: [NAV, { id: 'DS-HEAD', left: 240 }, { id: 'DS-LIST', left: 240, kids: rows(3) }] })).r).join('\n'));
  eq('UI-WEB-310 each column is the smallest left edge of its blocks and the columns are ascending', 'count=2 left=10,50', drift.describe(snap({ tops: [{ id: 'A', left: 50 }, { id: 'B', left: 12 }, { id: 'C', left: 10 }], container: [0, 100], area: [0, 100] }), new Set(), 100).columns.value);
}

// ---- UI-WEB-319: the merge rule of the columns, against the smallest edge of the open column, never chained --------------------------------
{
  const columns = (...lefts) => drift.describe(snap({ tops: lefts.map((left, i) => ({ id: `DS-B${i}`, left })), container: [0, 100], area: [0, 100] }), new Set(), 100).columns.value;
  eq('UI-WEB-319 UI-WEB-310 edges 0, 3, 6: the 6 is 6 px from the smallest edge of the open column, so it opens a new one: two columns 0 and 6', 'count=2 left=0,6', columns(0, 3, 6));
  eq('UI-WEB-319 edges are merged against the smallest edge, never chained from the previous edge: 0, 3, 6, 9 are the columns 0 and 6, not one', 'count=2 left=0,6', columns(0, 3, 6, 9));
  eq('UI-WEB-319 an edge exactly 4 px from the smallest edge joins its column, the value being that smallest edge', 'count=1 left=0', columns(4, 0));
  eq('UI-WEB-319 the edges are sorted first, so the order of the blocks is no matter', 'count=2 left=0,6', columns(6, 0, 3));
  eq('UI-WEB-318 the finding SAMPLE-DRIFT is one of the findings of compare (the line of UI-WEB-315 and UI-WEB-316 is printed by the engine)', true, fs.readFileSync(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screenshots-core.cjs'), 'utf8').includes('`SAMPLE-DRIFT ${entity} ${name}`'));
}

// ---- UI-WEB-312: the blocks alone ------------------------------------------------------------------------------------------------------------
{
  const { r } = pair(storyPage({ tops: [NAV, { id: 'DS-HEAD', left: 232 }, { id: 'DS-LIST', left: 232, kids: rows(3) }, { id: 'DS-FOOT', left: 232 }] }));
  eq('UI-WEB-312 UI-WEB-315 a block that the story has and the sample lacks is exactly one finding that names the blocks, both lists in document order', line('default@1280', 'blocks', 'DS-HEAD,DS-LIST,DS-ROW', 'DS-HEAD,DS-LIST,DS-ROW,DS-FOOT'), driftLines(r).join('\n'));
  eq('UI-WEB-312 the same blocks in another order are a difference', line('default@1280', 'blocks', 'DS-HEAD,DS-LIST,DS-ROW', 'DS-LIST,DS-ROW,DS-HEAD'), driftLines(pair(storyPage({ tops: [NAV, { id: 'DS-LIST', left: 232, kids: rows(3) }, { id: 'DS-HEAD', left: 232 }] })).r).join('\n'));
  eq('UI-WEB-308 the ID of a block is its data-ds value without the version: another version is no difference', '', driftLines(pair(storyPage({ tops: [NAV, { id: 'DS-HEAD@7', left: 232 }, { id: 'DS-LIST@3', left: 232, kids: rows(3) }] })).r).join('\n'));
}

// ---- UI-WEB-314: the overflow alone, at the narrowest width only ----------------------------------------------------------------------------
{
  const wide = storyPage({ scroll: 1500, client: 1280 });
  const { r } = pair(wide);
  eq('UI-WEB-314 UI-WEB-315 a story that scrolls sideways against a sample that does not is exactly one finding that names the overflow (a single width is the narrowest)', line('default@1280', 'overflow', 'no', 'yes'), driftLines(r).join('\n'));
  eq('UI-WEB-314 UI-WEB-313 a document wider than the window by the tolerance only is no overflow', '', driftLines(pair(storyPage({ scroll: 1284, client: 1280 })).r).join('\n'));
  eq('UI-WEB-314 a sample that scrolls against a story that does not is a difference too', line('default@1280', 'overflow', 'yes', 'no'), driftLines(pair(storyPage(), { sample: samplePage({ scroll: 1400 }) }).r).join('\n'));
  // two widths: the story overflows at the wide one only, so the narrowest is judged and the wide one is not
  const two = adopted(build([1280, 390]));
  storyAt(two, { geometryAt: { 1280: storyPage({ scroll: 1500 }), 390: storyPage() } });
  eq('UI-WEB-314 the overflow is compared at the narrowest width only: none at 390 px, no line for the overflow at 1280 px', '', driftLines(compare(two, SCREENS)).join('\n'));
  storyAt(two, { geometryAt: { 1280: storyPage(), 390: storyPage({ scroll: 500, client: 390 }) } });
  eq('UI-WEB-314 UI-WEB-315 an overflow at 390 px, the narrowest, names that width', line('default@390', 'overflow', 'no', 'yes'), driftLines(compare(two, SCREENS)).join('\n'));
  eq('UI-WEB-306 UI-WEB-315 every width is a pair of its own: the sample is rendered once at each, in the content area of the story at that width', 'sampleSnapshot default.html 1000|sampleSnapshot default.html 1000', (() => {
    const log = path.join(two, 'fake2.log');
    compare(two, SCREENS, [], { UI_WEB_FAKE_LOG: log });
    return fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('sampleSnapshot')).sort().join('|');
  })());
}

// ---- UI-WEB-311: runs of repeated sibling blocks ----------------------------------------------------------------------------------------------
{
  eq('UI-WEB-311 a repeated-sibling run of another length (two rows in the sample, forty in the story) is no finding', '', driftLines(pair(storyPage({ tops: [NAV, { id: 'DS-HEAD', left: 232 }, { id: 'DS-LIST', left: 232, kids: rows(40) }] })).r).join('\n'));
  eq('UI-WEB-311 a run of top-level blocks is collapsed too: three tiles against one', '', driftLines(pair(storyPage({ tops: [NAV, { id: 'DS-HEAD', left: 232 }, { id: 'DS-HEAD', left: 600 }, { id: 'DS-HEAD', left: 900 }, { id: 'DS-LIST', left: 232, kids: rows(3) }] })).r).join('\n'));
  const inside = (kids) => ({ id: 'DS-LIST', left: 232, kids: [{ id: 'DS-ROW', left: 232 }, { id: 'DS-ROW', left: 232, kids: [{ id: 'DS-CELL', left: 232 }] }, ...kids] });
  eq('UI-WEB-311 everything inside the blocks of a run after the first is dropped with them', '', driftLines(pair(storyPage({ tops: [NAV, { id: 'DS-HEAD', left: 232 }, inside([])] })).r).join('\n'));
  // blocks of one ID that another block separates are not a run; the parent element is the same for the kids of one list
  const sep = pair(storyPage({ tops: [NAV, { id: 'DS-HEAD', left: 232 }, { id: 'DS-LIST', left: 232, kids: [{ id: 'DS-ROW', left: 232 }, { id: 'DS-TAG', left: 232 }, { id: 'DS-ROW', left: 232 }] }] }));
  eq('UI-WEB-311 blocks of one ID that another block separates are not a run: the list holds both', line('default@1280', 'blocks', 'DS-HEAD,DS-LIST,DS-ROW', 'DS-HEAD,DS-LIST,DS-ROW,DS-TAG,DS-ROW'), driftLines(sep.r).join('\n'));
  const other = snap({ tops: [{ id: 'DS-ROW', left: 0 }, { id: 'DS-ROW', left: 0, parent: 9 }], container: [0, 100], area: [0, 100] });
  eq('UI-WEB-311 blocks with different parent elements are not a run', 'DS-ROW,DS-ROW', drift.describe(other, new Set(), 100).blocks.value);
}

// ---- several facts, the render failures, the states and entities that are not judged -------------------------------------------------------------
{
  const { r } = pair(storyPage({ tops: [NAV, { id: 'DS-HEAD', left: 232 }, { id: 'DS-FOOT', left: 232 }], container: [232, 900] }));
  eq('UI-WEB-315 a pair that differs in several facts at one width gives one line for each, in byte order', [line('default@1280', 'blocks', 'DS-HEAD,DS-LIST,DS-ROW', 'DS-HEAD,DS-FOOT'), line('default@1280', 'container', 'x=32 width=936', 'x=32 width=900')].join('\n'), driftLines(r).join('\n'));

  const noRoot = pair(storyPage(), { extra: { color: null } });
  eq('UI-WEB-316 a story that gives no page is the render line with the sample ok and the story no-root', line('default@1280', 'render', 'ok', 'no-root'), driftLines(noRoot.r).join('\n'));
  check('UI-WEB-316 the NO-ROOT finding of the story is printed as well', lines(noRoot.r).some((l) => l.startsWith('NO-ROOT ')), out(noRoot.r));
  const broken = pair(storyPage(), { extra: { fail: true } });
  eq('UI-WEB-316 a story that does not render is the render line, never a skipped pair and never the end of the run', line('default@1280', 'render', 'ok', 'error'), driftLines(broken.r).join('\n'));
  eq('UI-WEB-316 UI-WEB-317 a render failure fails the run', 1, broken.r.status);
  eq('UI-WEB-316 a story with no snapshot is a story that cannot be read: story=error', line('default@1280', 'render', 'ok', 'error'), driftLines(pair(null).r).join('\n'));
  const rootOf = (sampleText, widths) => adopted(build(widths || [1280], { samples: { [`${HOME}/design/samples/default.html`]: sampleText } }));
  const noSnap = rootOf('<p></p>');
  eq('UI-WEB-316 a sample whose snapshot cannot be taken is sample=error', line('default@1280', 'render', 'error', 'ok'), driftLines(compare(noSnap, SCREENS)).join('\n'));
  const unreadable = rootOf('<p></p><!--unreadable-->');
  eq('UI-WEB-316 a sample that cannot be loaded is sample=unreadable', line('default@1280', 'render', 'unreadable', 'ok'), driftLines(compare(unreadable, SCREENS)).join('\n'));
  storyAt(unreadable, { fail: true });
  eq('UI-WEB-316 both sides failing is one line naming both reasons', line('default@1280', 'render', 'unreadable', 'error'), driftLines(compare(unreadable, SCREENS)).join('\n'));
  const wide = rootOf('<p></p><!--unreadable-->', [1280, 390]);
  eq('UI-WEB-316 the render line is printed once per width', [line('default@1280', 'render', 'unreadable', 'ok'), line('default@390', 'render', 'unreadable', 'ok')].join('\n'), driftLines(compare(wide, SCREENS)).join('\n'));

  // the second state of the screen has no story: it is not judged, and the layout (listed, with a story and a sample of its own) is not judged either
  const only = compare(adopted(build([1280])), SCREENS);
  check('UI-WEB-305 a state with a sample and no story gives no finding, and a layout is not judged', !out(only).includes('empty') && !out(only).includes(MAIN), out(only));
  check('UI-WEB-305 the screen state is not judged without a story of the state: only the state of the story is a pair', !lines(only).some((l) => l.startsWith('MISSING-')), out(only));
}

// ---- UI-WEB-317: with --release, and no image counted ------------------------------------------------------------------------------------------------
{
  const { root } = pair(storyPage({ container: [232, 900] }));
  const release = compare(root, SCREENS, ['--release']);
  eq('UI-WEB-317 the finding fails the run with --release as well, with the same line', line('default@1280', 'container', 'x=32 width=936', 'x=32 width=900'), driftLines(release).join('\n'));
  eq('UI-WEB-317 it is exit 1', 1, release.status);
  check('UI-WEB-317 it is no debt line', !out(release).includes('DEBT-'), out(release));
  const clean = pair(storyPage());
  eq('UI-WEB-317 the check compares no image: the N of the OK line is that of the baselines alone', 'ui-web-screenshots: OK (2 images)', out(clean.r));
  const profile = fs.readFileSync(SCRIPT, 'utf8');
  check('UI-WEB-305 the check belongs to the web layer: its profile switches it on', profile.includes('sampleDrift: require('));
  const rn = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-screenshots.cjs'), 'utf8');
  check('UI-WEB-305 the React Native profile does not switch it on', !rn.includes('sampleDrift'));
}
