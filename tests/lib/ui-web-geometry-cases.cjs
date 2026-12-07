// tests/lib/ui-web-geometry-cases.cjs — the cases of tests/ui-web-geometry.test.sh (Task #1264; facts UI-WEB-275 to UI-WEB-280): the geometry
// rules that `ui-web-screenshots.cjs compare` evaluates on the page of every state story it renders. The rule `row-end-slot` is run on
// snapshots directly, and `compare` is run end to end against the browser-free renderer of tests/lib/fake-renderer.cjs, whose story files
// carry the snapshot of the page of the story. The reading of a real page (the attribute `data-ds-end`, the boxes) is the browser case
// tests/lib/ui-web-geometry-browser-cases.cjs. Elements are neutral. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq: strictEq, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const { world } = require('./combination-world.cjs');

const SCRIPT = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const FAKE = path.join(__dirname, 'fake-renderer.cjs');
const COMBINATION_RENDERER = path.join(__dirname, 'combination-renderer.cjs');
const geometry = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-geometry.cjs'));
const rule = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-geometry-row-end-slot.cjs'));

// eq compares with ===, so an array or an object is compared as its JSON.
const eq = (label, expected, actual) => strictEq(label, typeof expected === 'object' ? JSON.stringify(expected) : expected, typeof actual === 'object' ? JSON.stringify(actual) : actual);

// ---- the snapshots -------------------------------------------------------------------------------------------------------------------------
// An instance of the element `id` under the parent number `parent`, whose end slot has the edges `left` and `right` (null: it marks none).
const row = (id, parent, left, right) => ({ id, parent, end: left === null ? null : { left, right } });
const page = (...instances) => ({ instances });
// Three sibling rows whose end slots follow their labels: the ragged list.
const RAGGED = page(row('DS-ROW@1', 0, 120, 200), row('DS-ROW@1', 0, 168.5, 248.5), row('DS-ROW@1', 0, 120, 200));
const RAGGED_DETAIL = 'DS-ROW group=1 left=120,168.5,120 right=200,248.5,200';
// Left edges equal, right edges differ (the end slots have their own width) and right edges equal, left edges differ.
const LEFT_ALIGNED = page(row('DS-ROW@1', 0, 120, 160), row('DS-ROW@1', 0, 120, 190), row('DS-ROW@1', 0, 120, 175));
const RIGHT_ALIGNED = page(row('DS-ROW@1', 0, 100, 200), row('DS-ROW@1', 0, 150, 200), row('DS-ROW@1', 0, 130, 200));

// ---- UI-WEB-279, UI-WEB-280: the rule ------------------------------------------------------------------------------------------------------
{
  eq('UI-WEB-280 the rule is named row-end-slot', 'row-end-slot', rule.name);
  eq('UI-WEB-279 UI-WEB-280 a ragged list is one violation: the ID without version, group 1, the left and right edges of every end slot in document order',
    [RAGGED_DETAIL], rule.judge(RAGGED).slice());
  eq('UI-WEB-279 a list whose left edges are equal is aligned', 0, rule.judge(LEFT_ALIGNED).length);
  eq('UI-WEB-279 a list whose right edges are equal is aligned', 0, rule.judge(RIGHT_ALIGNED).length);
  eq('UI-WEB-279 a group of one is not judged', 0, rule.judge(page(row('DS-ROW@1', 0, 10, 50))).length);
  eq('UI-WEB-279 an instance that marks no end slot is in no group, so a group of two with one of them marking none is a group of one', 0, rule.judge(page(row('DS-ROW@1', 0, 10, 50), row('DS-ROW@1', 0, null))).length);
  eq('UI-WEB-279 an element that marks no end slot is never judged', 0, rule.judge(page(row('DS-ROW@1', 0, null), row('DS-ROW@1', 0, null), row('DS-ROW@1', 0, null))).length);

  const edge = (a, b) => rule.judge(page(row('DS-ROW@1', 0, a, a + 50), row('DS-ROW@1', 0, b, b + 80))).length;
  eq('UI-WEB-279 left edges 1 px apart are aligned (the tolerance is 1 CSS px)', 0, edge(120, 121));
  eq('UI-WEB-279 left edges 1.5 px apart, and right edges as far apart, are a violation', 1, rule.judge(page(row('DS-ROW@1', 0, 120, 200), row('DS-ROW@1', 0, 121.5, 202))).length);
  eq('UI-WEB-279 right edges exactly 1 px apart with left edges far apart are aligned, however the floating point of the layout comes out', 0, rule.judge(page(row('DS-ROW@1', 0, 10, 100.1), row('DS-ROW@1', 0, 30, 101.1))).length);
  eq('UI-WEB-279 the tolerance is a constant of the layer', 1, rule.TOLERANCE_PX);

  eq('UI-WEB-279 the instances of one element with different versions are siblings of one group', 1, rule.judge(page(row('DS-ROW@1', 0, 120, 200), row('DS-ROW@2', 0, 140, 220))).length);
  eq('UI-WEB-279 an instance with no version is the same element as one with a version', 1, rule.judge(page(row('DS-ROW', 0, 120, 200), row('DS-ROW@1', 0, 140, 220))).length);
  eq('UI-WEB-279 whitespace around the value of data-ds is ignored', 1, rule.judge(page(row(' DS-ROW@1 ', 0, 120, 200), row('DS-ROW@1', 0, 140, 220))).length);
  eq('UI-WEB-279 two different elements under one parent are two groups, each of one: not judged', 0, rule.judge(page(row('DS-ROW@1', 0, 120, 200), row('DS-OTHER@1', 0, 140, 220))).length);
  eq('UI-WEB-279 the end slots of one element in two parents are judged per parent: each aligned in itself, so no violation', 0,
    rule.judge(page(row('DS-ROW@1', 0, 120, 200), row('DS-ROW@1', 0, 120, 200), row('DS-ROW@1', 1, 300, 380), row('DS-ROW@1', 1, 300, 380))).length);
  eq('UI-WEB-279 a single instance in each of two parents is two groups of one: not judged', 0, rule.judge(page(row('DS-ROW@1', 0, 120, 200), row('DS-ROW@1', 1, 300, 380))).length);

  // UI-WEB-280: the groups are numbered from 1 among the violating ones, in the document order of their first instance
  const two = page(
    row('DS-ROW@1', 0, 10, 60), row('DS-ROW@1', 0, 10, 60),
    row('DS-ROW@1', 1, 10, 60), row('DS-OTHER@1', 2, 5, 25),
    row('DS-ROW@1', 1, 30, 90), row('DS-OTHER@1', 2, 9, 29),
  );
  eq('UI-WEB-280 the number counts the violating groups only, in the document order of their first instance',
    ['DS-ROW group=1 left=10,30 right=60,90', 'DS-OTHER group=2 left=5,9 right=25,29'], rule.judge(two).slice());
  eq('UI-WEB-280 a coordinate is rounded to one decimal place and written without a trailing .0', ['DS-ROW group=1 left=0,12.3,0.1 right=50,60.7,50'].join(), rule.judge(page(row('DS-ROW@1', 0, -0, 50), row('DS-ROW@1', 0, 12.34, 60.66), row('DS-ROW@1', 0, 0.12, 50.04))).join());

  // UI-WEB-276: the list is closed, one module per rule
  eq('UI-WEB-276 the list of the layer holds the rule row-end-slot first', 'row-end-slot', (geometry.RULES[0] || {}).name);
  eq('UI-WEB-277 a violation is {rule, detail}', [{ rule: 'row-end-slot', detail: RAGGED_DETAIL }], geometry.judge(RAGGED).slice());
  eq('UI-WEB-277 an aligned page has none', 0, geometry.judge(LEFT_ALIGNED).length);
  const src = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-geometry.cjs'), 'utf8');
  check('UI-WEB-276 the list reads no config, flag or environment variable of the consumer', !/process\.(env|argv)/.test(src) && !/readFileSync|loadConfig/.test(src));
}

// ---- compare end to end --------------------------------------------------------------------------------------------------------------------
const out = (r) => r.stdout.trim();
function shots(root, ids, args, env, renderer) {
  put(root, 'elements.txt', `${ids.join('\n')}\n`);
  return run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'result'), '--renderer', renderer || FAKE].concat(args || []), { env: Object.assign({}, process.env, env || {}) });
}
const ALL = ['DS-BTN', 'DS-CARD', 'DS-LONE'];
const compare = (root, args, env) => { fs.rmSync(path.join(root, 'result'), { recursive: true, force: true }); return shots(root, ALL, args, env); };
const geometryLines = (r) => out(r).split('\n').filter((l) => l.startsWith('GEOMETRY '));
const CLEAN = /^ui-web-screenshots: OK \(\d+ images\)$/;
const SCREEN = 'src/features/profile/screens/home';
const LAYOUT = 'src/app/layouts/main';
const props = (extra) => Object.assign({ importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'default', color: '255,0,0' }, extra);
const BTN = 'src/btn/btn.stories.tsx';

// A project with a screen and a layout declared, the baselines of every state committed (adopted from a first run), and the stories `sb`.
function project(sb) {
  const root = fx.project({ layer: false });
  put(root, `${SCREEN}/design/samples/default.html`, '<p></p>');
  put(root, `${SCREEN}/design/home.json`, { level: 'screen', route: '/home', layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: `${SCREEN}/design/samples/default.html` }] });
  put(root, `${LAYOUT}/design/samples/default.html`, '<p></p>');
  put(root, `${LAYOUT}/design/main.json`, { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: `${LAYOUT}/design/samples/default.html` }] });
  fx.storybook(root, {});
  compare(root);
  fx.adopt(root, path.join(root, 'result'));
  fx.storybook(root, sb);
  return root;
}

// ---- UI-WEB-275, UI-WEB-277: an element story, merge request run and release run --------------------------------------------------------
{
  for (const args of [[], ['--release']]) {
    const label = args.join('') || 'merge request run';
    const ragged = project({ 'btn--default': props({ geometry: RAGGED }) });
    const r = compare(ragged, args);
    eq(`UI-WEB-275 UI-WEB-277 UI-WEB-280 a story whose rows are ragged is one GEOMETRY line with the rule, the story file, the element ID, the state and the detail (${label})`, `GEOMETRY row-end-slot ${BTN} DS-BTN default ${RAGGED_DETAIL}`, out(r));
    eq(`UI-WEB-277 the finding fails the run like MISMATCH (${label})`, 1, r.status);
    for (const [name, aligned] of [['left-aligned', LEFT_ALIGNED], ['right-aligned', RIGHT_ALIGNED]]) {
      fx.storybook(ragged, { 'btn--default': props({ geometry: aligned }) });
      const ok = compare(ragged, args);
      eq(`UI-WEB-279 the same story with ${name} end slots passes (${label})`, true, CLEAN.test(out(ok)) && ok.status === 0);
    }
    fx.storybook(ragged, { 'btn--default': props({ geometry: null }) });
    eq(`UI-WEB-275 a story that gives no geometry is not judged (${label})`, true, CLEAN.test(out(compare(ragged, args))));
  }
}

// ---- UI-WEB-275: no baseline needed ----------------------------------------------------------------------------------------------------------
{
  const root = fx.project({ layer: false });
  fx.storybook(root, { 'btn--default': props({ geometry: RAGGED }) });
  const r = compare(root);
  eq('UI-WEB-275 UI-WEB-29 a state with no baseline: the story is judged all the same, the GEOMETRY line sorts with the MISSING-BASELINE lines',
    ['GEOMETRY row-end-slot ' + BTN + ' DS-BTN default ' + RAGGED_DETAIL, 'MISSING-BASELINE DS-BTN default', 'MISSING-BASELINE DS-BTN hover', 'MISSING-BASELINE DS-CARD default', 'MISSING-BASELINE DS-LONE default'].join('\n'), out(r));
  eq('UI-WEB-277 and the run fails', 1, r.status);
}

// ---- UI-WEB-275, UI-WEB-277: a screen story and a layout story ---------------------------------------------------------------------------------
{
  const sb = {
    'home--default': props({ ds: null, screen: SCREEN, state: 'default', color: null, geometry: RAGGED }),
    'main--default': props({ ds: null, screen: LAYOUT, state: 'default', color: null, geometry: RAGGED }),
  };
  const both = [`GEOMETRY row-end-slot ${BTN} ${LAYOUT} default ${RAGGED_DETAIL}`, `GEOMETRY row-end-slot ${BTN} ${SCREEN} default ${RAGGED_DETAIL}`].join('\n');
  for (const args of [[], ['--release']]) {
    const label = args.join('') || 'merge request run';
    const root = project(sb);
    const r = compare(root, args);
    eq(`UI-WEB-275 UI-WEB-277 UI-BRD-29 a screen story and a layout story with ragged rows are a GEOMETRY line each, the entity being its path (${label})`, both, out(r));
    eq(`UI-WEB-277 the findings fail the run (${label})`, 1, r.status);
    fx.storybook(root, { 'home--default': sb['home--default'], 'main--default': Object.assign({}, sb['main--default'], { geometry: LEFT_ALIGNED }) });
    eq(`UI-WEB-275 the layout story with aligned end slots passes, the screen story still fails (${label})`, `GEOMETRY row-end-slot ${BTN} ${SCREEN} default ${RAGGED_DETAIL}`, out(compare(root, args)));
  }
  const noState = project({ 'home--default': props({ ds: null, screen: SCREEN, state: null, color: null, geometry: RAGGED }), 'plain--story': props({ ds: null, state: null, geometry: RAGGED }) });
  eq('UI-WEB-275 UI-WEB-127 a story with no state, and a story with neither ds nor screen, is not judged', true, CLEAN.test(out(compare(noState, ['--release']))));
  const noRoot = project({ 'btn--default': props({ color: null, geometry: RAGGED }) });
  const noRootRun = compare(noRoot);
  eq('UI-WEB-275 a story whose root is absent (NO-ROOT) is not judged', `NO-ROOT ${BTN} DS-BTN default`, out(noRootRun));
}

// ---- UI-WEB-275: the release run judges the stories no selected component owns, with one read each ---------------------------------------------
{
  const sb = { 'orphan--default': props({ importPath: './src/orphan/orphan.stories.tsx', geometry: RAGGED }) };
  const root = project(sb);
  const logFile = path.join(root, 'fake.log');
  const only = (args) => { fs.writeFileSync(path.join(root, 'card.txt'), 'DS-CARD\n'); fs.rmSync(path.join(root, 'result'), { recursive: true, force: true }); fs.rmSync(logFile, { force: true }); return run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'card.txt'), '--out', path.join(root, 'result'), '--renderer', FAKE].concat(args), { env: Object.assign({}, process.env, { UI_WEB_FAKE_LOG: logFile }) }); };
  const mr = only([]);
  eq('UI-WEB-275 a run without --release judges the stories that it renders: a story of no selected component is not one of them', true, CLEAN.test(out(mr)));
  const rel = only(['--release']);
  eq('UI-WEB-275 the release run judges every story of the build', `GEOMETRY row-end-slot src/orphan/orphan.stories.tsx DS-BTN default ${RAGGED_DETAIL}`, out(rel));
  const calls = fs.readFileSync(logFile, 'utf8').trim().split('\n').filter((l) => /^(story|params) /.test(l)).map((l) => l.split(' ')[1]);
  check('UI-WEB-275 the release run adds no render pass: it opens no story twice', new Set(calls).size === calls.length, calls.join(' '));
}

// ---- UI-WEB-277, UI-WEB-268: a combination story names the token --------------------------------------------------------------------------------
{
  const root = world();
  const stories = {
    'tog--default': { state: 'default' }, 'tog--secondary': { state: 'secondary' }, 'tog--pressed': { state: 'pressed' }, 'tog--loud': { state: 'loud' },
    'tog--sp': { state: 'pressed,secondary', geometry: RAGGED },
    'tog--undeclared': { state: 'ghost,pressed', geometry: RAGGED },
  };
  const entries = {};
  for (const [id, s] of Object.entries(stories)) {
    entries[id] = { type: 'story', id, name: id, title: id, importPath: './src/tog/tog.stories.tsx' };
    put(root, `storybook-static/${id}.story.json`, { ds: 'DS-TOG', screen: null, state: s.state, color: '0,0,0', geometry: s.geometry });
  }
  put(root, 'storybook-static/index.json', { v: 5, entries });
  const r = shots(root, ['DS-TOG'], [], undefined, COMBINATION_RENDERER);
  eq('UI-WEB-277 UI-WEB-268 a combination story is judged under the token (the names in the order of the states of the element); one that names an undeclared state is judged as written',
    [`GEOMETRY row-end-slot src/tog/tog.stories.tsx DS-TOG ghost,pressed ${RAGGED_DETAIL}`, `GEOMETRY row-end-slot src/tog/tog.stories.tsx DS-TOG secondary,pressed ${RAGGED_DETAIL}`].join('\n'), geometryLines(r).join('\n'));
}

// ---- UI-WEB-277: sorted with the others, printed once, never a debt line ---------------------------------------------------------------------------
{
  const root = project({ 'btn--default': props({ geometry: RAGGED }), 'btn--hover': props({ state: 'hover', color: '1,2,3', geometry: RAGGED }), 'btn--dup': props({ geometry: RAGGED }) });
  const r = compare(root);
  const lines = out(r).split('\n');
  const sorted = lines.slice().sort((a, b) => (Buffer.compare(Buffer.from(a), Buffer.from(b))));
  eq('UI-WEB-277 UI-WEB-30 the lines are sorted by line text in byte order with the others (a MISMATCH among them)', sorted.join('\n'), lines.join('\n'));
  check('UI-WEB-277 the MISMATCH of the changed story is among the lines', lines.some((l) => l.startsWith('MISMATCH ')), out(r));
  eq('UI-WEB-277 two stories of one file with one state and one violation print the line once', 1, lines.filter((l) => l === `GEOMETRY row-end-slot ${BTN} DS-BTN default ${RAGGED_DETAIL}`).length);
  eq('UI-WEB-277 the line of the other state names that state', 1, lines.filter((l) => l === `GEOMETRY row-end-slot ${BTN} DS-BTN hover ${RAGGED_DETAIL}`).length);
  check('UI-WEB-277 UI-WEB-62 no GEOMETRY line is a debt line', lines.every((l) => !l.startsWith('DEBT-') || !l.includes('GEOMETRY')), out(r));
}

// ---- UI-WEB-275: the web layer's ---------------------------------------------------------------------------------------------------------------
{
  const rnSrc = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-screenshots.cjs'), 'utf8');
  check('UI-WEB-275 the React Native profile does not switch the geometry rules on', !rnSrc.includes('geometry'));
  check('UI-WEB-275 the web profile switches them on', fs.readFileSync(SCRIPT, 'utf8').includes("geometry: require('./ui-web-geometry.cjs')"));
}

finish('the rule row-end-slot judges sibling end slots (tolerance 1 px, per parent, versions equal, numbered groups, rounded coordinates), and compare prints one failing GEOMETRY line per violation on element, combination, screen and layout stories in both runs, with no baseline needed, sorted with the other findings');
