// tests/lib/ui-web-combination-cases.cjs — the cases of tests/ui-web-combination.test.sh (Task #1260; facts UI-WEB-267 to UI-WEB-272 and the
// facts they extend: UI-WEB-18, UI-WEB-29, UI-WEB-30, UI-WEB-62, UI-WEB-123, UI-WEB-125, UI-WEB-127, UI-SCB-1, UI-SCB-2, UI-WA-2, UI-ANG-39):
// a story whose `state` is an array of state names is a combination story, compared with the baseline `design/baselines/<token>.png` of its
// combination. No browser: `compare` runs against tests/lib/combination-renderer.cjs, the accessibility gate against a stub driver, the preview
// templates through tests/lib/ui-preview-decorator.cjs. Elements and states are neutral (a toggle with `secondary`, `pressed` and `loud`).
// Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish, readText } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const { decoratorOf } = require('./ui-preview-decorator.cjs');

const SCRIPT = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const RENDERER = path.join(__dirname, 'combination-renderer.cjs');
const png = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const gate = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-a11y.cjs'));

const { TOG, NB, STORY_FILE, COMPONENT, page, world } = require('./combination-world.cjs');
const out = (r) => r.stdout.trim();
const lines = (r) => (r.stdout.trim() === '' ? [] : r.stdout.trim().split('\n'));

const SINGLES = {
  'tog--default': { state: 'default' },
  'tog--secondary': { state: 'secondary' },
  'tog--pressed': { state: 'pressed' },
  'tog--loud': { state: 'loud' },
};
const baselinesOf = (root, entity) => path.join(root, ...entity.split('/'), 'design', 'baselines');
const pixelOf = (file) => Array.from(png.decode(fs.readFileSync(file)).rows[0].subarray(0, 3)).join(',');

// The built "Storybook" for the fake renderer. A story is {state, color?, ds?, importPath?}: the state is the text the preview template
// puts in `data-ui-web-state`; a colour `of:<token>` is the pixel of the committed baseline of that token (the look of a component that
// equals its baseline), black while there is none.
function storybook(root, stories) {
  const all = Object.assign({}, stories);
  const entries = {};
  fs.rmSync(path.join(root, 'storybook-static'), { recursive: true, force: true });
  for (const [id, s] of Object.entries(all)) {
    const ds = s.ds === undefined ? 'DS-TOG' : s.ds;
    const importPath = s.importPath || (ds === 'DS-NB' ? './src/nb/nb.stories.tsx' : `./${STORY_FILE}`);
    let color = s.color === undefined ? `of:${s.state}` : s.color;
    if (typeof color === 'string' && color.startsWith('of:')) {
      const file = path.join(baselinesOf(root, ds === 'DS-NB' ? NB : TOG), `${color.slice(3)}.png`);
      color = fs.existsSync(file) ? pixelOf(file) : '0,0,0';
    }
    entries[id] = { type: 'story', id, name: id, title: id, importPath };
    put(root, `storybook-static/${id}.story.json`, { ds, screen: s.screen || null, state: s.state, color });
  }
  put(root, 'storybook-static/index.json', { v: 5, entries });
}

function compare(root, ids, args, env) {
  put(root, 'elements.txt', `${ids.join('\n')}\n`);
  const r = run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'result'), '--renderer', RENDERER].concat(args || []), env === undefined ? undefined : { env: Object.assign({}, process.env, env) });
  return r;
}
// The proposed baselines of the last run, committed as the Designer does (UI-WEB-38): every <ID>/<name>.png of --out into the entity folder.
function adopt(root) {
  for (const [id, entity] of [['DS-TOG', TOG], ['DS-NB', NB]]) {
    const from = path.join(root, 'result', id);
    if (!fs.existsSync(from)) continue;
    fx.copyDir(from, baselinesOf(root, entity));
  }
}
function listing(dir) {
  const files = [];
  const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(d, e.name), r); else files.push(r); } };
  if (fs.existsSync(dir)) walk(dir, '');
  return files.sort();
}
const COMBO_STORIES = {
  'tog--sp-a': { state: 'pressed,secondary', color: 'of:secondary,pressed' },
  'tog--sp-b': { state: 'secondary,pressed', color: 'of:secondary,pressed' },
  'tog--sp-c': { state: 'pressed,pressed,secondary', color: 'of:secondary,pressed' },
};
// A world with the baselines of every state and of the combination `secondary,pressed` committed, and the stories equal to them.
function adopted(options) {
  const root = world(options);
  storybook(root, Object.assign({}, SINGLES, COMBO_STORIES));
  compare(root, ['DS-TOG']);
  adopt(root);
  fs.rmSync(path.join(root, 'result'), { recursive: true, force: true });
  storybook(root, Object.assign({}, SINGLES, COMBO_STORIES));
  return root;
}

// ---- UI-WEB-267 UI-WEB-268 UI-WEB-269 UI-SCB-1 UI-SCB-2: two orders of one set share one baseline ----------------------------------------------
{
  const root = world();
  storybook(root, Object.assign({}, SINGLES, COMBO_STORIES));
  const first = compare(root, ['DS-TOG']);
  eq('UI-WEB-269 UI-WEB-268 UI-WEB-30 no baseline: every state and the combination named by the stories is a MISSING-BASELINE, with the token in the state field',
    ['MISSING-BASELINE DS-TOG default', 'MISSING-BASELINE DS-TOG loud', 'MISSING-BASELINE DS-TOG pressed', 'MISSING-BASELINE DS-TOG secondary', 'MISSING-BASELINE DS-TOG secondary,pressed'].join('\n'), out(first));
  eq('UI-WEB-269 findings exit 1', 1, first.status);
  const files = listing(path.join(root, 'result'));
  check('UI-WEB-268 UI-SCB-2 the proposed baseline of the combination is <ID>/<token>.png in --out, the token in the order of the palette', files.includes('DS-TOG/secondary,pressed.png'), files.join(' '));
  check('UI-WEB-268 no file is named by the order a story wrote', !files.some((f) => f.includes('pressed,secondary')), files.join(' '));
  check('UI-WEB-269 the image of a story naming the combination is written under the token', files.includes('stories/src/tog/tog.tsx/DS-TOG/secondary,pressed.png'), files.join(' '));
  check('UI-WEB-269 no scratch page is left in --out', !files.some((f) => f.endsWith('.html')), files.join(' '));
  check('UI-WEB-269 UI-WEB-274 a combination sample has its own look: it is neither the sample of secondary nor that of pressed',
    pixelOf(path.join(root, 'result/DS-TOG/secondary,pressed.png')) !== pixelOf(path.join(root, 'result/DS-TOG/secondary.png')) && pixelOf(path.join(root, 'result/DS-TOG/secondary,pressed.png')) !== pixelOf(path.join(root, 'result/DS-TOG/pressed.png')));
  adopt(root);
  storybook(root, Object.assign({}, SINGLES, COMBO_STORIES));
  eq('UI-WEB-268 UI-SCB-1 the baseline is design/baselines/<token>.png of the entity folder', true, fs.existsSync(path.join(baselinesOf(root, TOG), 'secondary,pressed.png')));
  eq('UI-WEB-268 only one baseline for the set, whatever the order of the stories', false, fs.existsSync(path.join(baselinesOf(root, TOG), 'pressed,secondary.png')));
  const second = compare(root, ['DS-TOG']);
  eq('UI-WEB-267 UI-WEB-268 UI-WEB-269 UI-WEB-30 three stories of one set (two orders, one name repeated) equal the one baseline: clean, N counting 4 samples, 4 states stories, the combination sample and its 3 stories',
    'ui-web-screenshots: OK (12 images)', out(second));
  eq('UI-WEB-30 a clean run exits 0', 0, second.status);
}

// ---- UI-WEB-269: a changed own change of one state turns the combination stale ----------------------------------------------------------------------
{
  const root = adopted();
  put(root, `${TOG}/design/samples/pressed.html`, page('DS-TOG@1', 'tog', ' title="q"'));
  const r = compare(root, ['DS-TOG']);
  const got = lines(r);
  eq('UI-WEB-269 UI-WEB-271 the own change of `pressed` changed: the state and the combination are STALE-BASELINE, two lines', 2, got.length);
  check('UI-WEB-271 the state is STALE-BASELINE ending with max-delta and pixels', /^STALE-BASELINE DS-TOG pressed max-delta=\d+ pixels=16$/.test(got[0] || ''), got[0]);
  check('UI-WEB-269 UI-WEB-271 the combination is STALE-BASELINE with the token, ending with max-delta and pixels', /^STALE-BASELINE DS-TOG secondary,pressed max-delta=\d+ pixels=16$/.test(got[1] || ''), got[1]);
  eq('UI-WEB-269 a stale combination exits 1', 1, r.status);
  check('UI-WEB-269 the difference image of the combination is written under the token', listing(path.join(root, 'result')).includes('diff/DS-TOG/secondary,pressed.png'), listing(path.join(root, 'result')).join(' '));
  // a change of a state the combination does not name leaves it clean
  const other = adopted();
  put(other, `${TOG}/design/samples/loud.html`, page('DS-TOG@1', 'tog', ' title="m"'));
  eq('UI-WEB-269 a changed sample of a state that the combination does not name leaves the combination alone', 'STALE-BASELINE DS-TOG loud', out(compare(other, ['DS-TOG'])).replace(/ max-delta=\d+ pixels=\d+$/, ''));
}

// ---- UI-WEB-269 UI-WEB-30: a story that differs from the composed sample is a MISMATCH with the token ------------------------------------------------
{
  const root = adopted();
  storybook(root, Object.assign({}, SINGLES, COMBO_STORIES, { 'tog--sp-b': { state: 'secondary,pressed', color: '1,2,3' } }));
  const r = compare(root, ['DS-TOG']);
  eq('UI-WEB-269 UI-WEB-30 the story that differs from the baseline is a MISMATCH naming the component, the element and the token', `MISMATCH ${COMPONENT} DS-TOG secondary,pressed`, out(r));
  eq('UI-WEB-269 a mismatch exits 1', 1, r.status);
  const files = listing(path.join(root, 'result'));
  check('UI-WEB-269 the difference image of the story is written under the token', files.includes('diff/src/tog/tog.tsx/DS-TOG/secondary,pressed.png'), files.join(' '));
  // a combination with no baseline compares no story (UI-WEB-29)
  fs.rmSync(path.join(baselinesOf(root, TOG), 'secondary,pressed.png'));
  eq('UI-WEB-269 UI-WEB-29 a combination with no baseline compares no story: only the MISSING-BASELINE', 'MISSING-BASELINE DS-TOG secondary,pressed', out(compare(root, ['DS-TOG'])));
}

// ---- UI-WEB-268: a baseline file is judged only when a story names its combination, and only under the canonical token --------------------------------
{
  const root = adopted();
  storybook(root, SINGLES);
  const r = compare(root, ['DS-TOG']);
  eq('UI-WEB-268 UI-WEB-269 a baseline of a combination that no story names is judged by nothing, and no combination is required (no MISSING-STORY): the run counts the 4 samples and 4 stories only', 'ui-web-screenshots: OK (8 images)', out(r));
  check('UI-WEB-269 nothing is composed for it: no proposed baseline of the combination', !listing(path.join(root, 'result')).some((f) => f.includes('secondary,pressed')), listing(path.join(root, 'result')).join(' '));
  // a file under a token that is not the canonical one is judged by nothing, so the combination has no baseline
  const noncanonical = adopted();
  fs.renameSync(path.join(baselinesOf(noncanonical, TOG), 'secondary,pressed.png'), path.join(baselinesOf(noncanonical, TOG), 'pressed,secondary.png'));
  eq('UI-WEB-268 a baseline named by the order a story wrote is judged by nothing', 'MISSING-BASELINE DS-TOG secondary,pressed', out(compare(noncanonical, ['DS-TOG'])));
  // a combination story of an element that is not in the run is not compared
  const other = world();
  storybook(other, Object.assign({}, SINGLES, COMBO_STORIES, { 'nb--a': { state: 'a', ds: 'DS-NB', color: '0,0,0' }, 'nb--b': { state: 'b', ds: 'DS-NB', color: '0,0,0' } }));
  eq('UI-WEB-269 the combinations of an element that is not in the run are not composed or compared', 'MISSING-BASELINE DS-NB a\nMISSING-BASELINE DS-NB b', out(compare(other, ['DS-NB'])));
}

// ---- UI-WEB-267: a set of one distinct name is the state story of that name -------------------------------------------------------------------------------
{
  const root = adopted();
  // `['secondary']` and `['secondary', 'secondary']` reach the page as `secondary` and `secondary,secondary`
  storybook(root, Object.assign({}, SINGLES, { 'tog--sec-array': { state: 'secondary', color: 'of:secondary' }, 'tog--sec-twice': { state: 'secondary,secondary', color: 'of:secondary' } }));
  eq('UI-WEB-267 an array of one distinct name is the single-state story of that name: compared with the baseline of the state, no combination', 'ui-web-screenshots: OK (10 images)', out(compare(root, ['DS-TOG'])));
  storybook(root, Object.assign({}, SINGLES, { 'tog--sec-array': { state: 'secondary,secondary', color: '9,9,9' } }));
  eq('UI-WEB-267 UI-WEB-30 and it is a MISMATCH of that state when it differs', `MISMATCH ${COMPONENT} DS-TOG secondary`, out(compare(root, ['DS-TOG'])));
}

// ---- UI-WEB-269: a run that names no combination never loads the composer (and with it ui-web-embed.cjs) --------------------------------------------------
{
  const loads = (root, stories) => {
    storybook(root, stories);
    put(root, 'elements.txt', 'DS-TOG\n');
    const log = path.join(root, 'loads.log');
    const r = require('child_process').spawnSync(process.execPath, ['--require', path.join(__dirname, 'load-log.cjs'), SCRIPT, '--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'result'), '--renderer', RENDERER], { encoding: 'utf8', env: Object.assign({}, process.env, { LOAD_LOG: log, LOAD_LOG_MATCH: 'ui-web-embed.cjs' }) });
    return { status: r.status, loaded: fs.existsSync(log) };
  };
  eq('UI-WEB-269 a run with single-state stories only loads no composer', false, loads(world(), SINGLES).loaded);
  eq('UI-WEB-269 a run with a combination story loads it', true, loads(world(), Object.assign({}, SINGLES, COMBO_STORIES)).loaded);
}

// ---- UI-WEB-269 UI-WEB-224: the base state in a combination adds nothing, and the composed page keeps the stylesheets of its host page ------------------------
{
  const root = world();
  storybook(root, Object.assign({}, SINGLES, { 'tog--ds': { state: 'secondary,default', color: '0,0,0' } }));
  const r = compare(root, ['DS-TOG']);
  eq('UI-WEB-269 UI-WEB-224 the combination of the base state and `secondary` is named by its token, in the palette order', 'MISSING-BASELINE DS-TOG default\nMISSING-BASELINE DS-TOG default,secondary\nMISSING-BASELINE DS-TOG loud\nMISSING-BASELINE DS-TOG pressed\nMISSING-BASELINE DS-TOG secondary', out(r));
  const result = path.join(root, 'result', 'DS-TOG');
  eq('UI-WEB-269 UI-WEB-274 UI-WEB-224 the base state contributes no change: the sample of `default,secondary` is that of `secondary`', pixelOf(path.join(result, 'secondary.png')), pixelOf(path.join(result, 'default,secondary.png')));
  // the composed page is the page of the base state with the composed root, and a <base> for the folder of that page
  const compose = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-combination.cjs')).createComposer(root, require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs')).readPalette(root).elements);
  const composed = compose('DS-TOG', ['secondary', 'pressed']);
  const folder = `${require('url').pathToFileURL(path.join(root, ...`${TOG}/design/samples`.split('/'))).href}/`;
  check('UI-WEB-274 the composed page keeps the head of the page of the base state and adds a <base> for its folder first', composed.html.includes(`<head><base href="${folder}"><title>t</title><link rel="stylesheet" href="../tog.css">`), composed.html);
  check('UI-WEB-274 the composed page has the root of the composition: both classes and the title of the label', composed.html.includes('class="tog tog-secondary"') && composed.html.includes('<span class="tog-label" title="p">'), composed.html);
  check('UI-WEB-274 the rest of the page of the base state is kept', composed.html.includes('<p>outside</p>') && composed.html.startsWith('<!doctype html>'), composed.html);
  eq('UI-WEB-274 the composed page is the page of the base state', `${TOG}/design/samples/default.html`, composed.sample);
}

// ---- UI-WEB-272 UI-WEB-125: an undeclared name -----------------------------------------------------------------------------------------------------------
{
  const root = adopted();
  const bad = Object.assign({}, SINGLES, COMBO_STORIES, { 'tog--bad': { state: 'pressed,ghost,pressed', color: 'of:pressed' } });
  storybook(root, bad);
  const r = compare(root, ['DS-TOG']);
  eq('UI-WEB-272 UI-WEB-125 a combination story naming an undeclared state is UNDECLARED-STATE with the distinct names in the order written, and nothing else is reported', `UNDECLARED-STATE ${STORY_FILE} DS-TOG pressed,ghost`, out(r));
  eq('UI-WEB-272 it fails the run', 1, r.status);
  const files = listing(path.join(root, 'result'));
  check('UI-WEB-272 the story is compared with nothing: no image of it, no combination composed for it', !files.some((f) => f.includes('ghost')) && !files.some((f) => f.includes('tog--bad')), files.join(' '));
  const release = compare(root, ['DS-TOG'], ['--release']);
  eq('UI-WEB-272 UI-WEB-30 with --release it is the same failing line, never a debt line', `UNDECLARED-STATE ${STORY_FILE} DS-TOG pressed,ghost`, out(release));
  // the only story that names the combination is undeclared: the combination is composed for no story
  const alone = adopted();
  storybook(alone, Object.assign({}, SINGLES, { 'tog--bad': { state: 'ghost,secondary', color: '0,0,0' } }));
  const a = compare(alone, ['DS-TOG']);
  eq('UI-WEB-272 a combination named only by an undeclared story is not composed', `UNDECLARED-STATE ${STORY_FILE} DS-TOG ghost,secondary`, out(a));
  // a string `state` with a name that is undeclared is judged as before
  const plain = adopted();
  storybook(plain, Object.assign({}, SINGLES, { 'tog--ghost': { state: 'ghost', color: '0,0,0' } }));
  eq('UI-WEB-125 a single undeclared name is the same line as before', `UNDECLARED-STATE ${STORY_FILE} DS-TOG ghost`, out(compare(plain, ['DS-TOG'])));
}

// ---- UI-WEB-270 UI-WEB-30 UI-WEB-62: a combination the composer refuses ------------------------------------------------------------------------------------
{
  const root = adopted();
  // a baseline file exists for the refused combination: it is compared with nothing too
  fs.copyFileSync(path.join(baselinesOf(root, TOG), 'pressed.png'), path.join(baselinesOf(root, TOG), 'pressed,loud.png'));
  storybook(root, Object.assign({}, SINGLES, COMBO_STORIES, { 'tog--pl-a': { state: 'loud,pressed', color: '4,4,4' }, 'tog--pl-b': { state: 'pressed,loud', color: '5,5,5' } }));
  const r = compare(root, ['DS-TOG']);
  eq('UI-WEB-270 a state conflict is one UNCOMPOSABLE-COMBINATION line per element and combination, with the composer\'s line without its position as the reason, however many stories name it',
    'UNCOMPOSABLE-COMBINATION DS-TOG pressed,loud EMBED-STATE-CONFLICT DS-TOG pressed,loud attribute root.0 title pressed loud', out(r));
  eq('UI-WEB-270 it fails the run', 1, r.status);
  const files = listing(path.join(root, 'result'));
  check('UI-WEB-270 its stories and its baseline are compared with nothing: no image of the combination or of its stories', !files.some((f) => f.includes('pressed,loud')), files.join(' '));
  const release = compare(root, ['DS-TOG'], ['--release']);
  eq('UI-WEB-270 UI-WEB-62 with --release the same failing line', out(r), out(release));
  eq('UI-WEB-270 with --release exit 1', 1, release.status);
  // an older declared version turns a MISMATCH into a debt line, never this finding
  const old = adopted({ version: 2, declared: 1 });
  storybook(old, Object.assign({}, SINGLES, COMBO_STORIES, { 'tog--pl-a': { state: 'loud,pressed', color: '4,4,4' } }));
  const o = compare(old, ['DS-TOG']);
  check('UI-WEB-270 UI-WEB-62 a component that declares an older version still has no debt line for it: the failing line, exit 1', out(o).startsWith('UNCOMPOSABLE-COMBINATION DS-TOG pressed,loud ') && !out(o).includes('DEBT-') && o.status === 1, out(o));
}
{
  // no base state, an unusable source and a root of another tag
  const root = world();
  storybook(root, { 'nb--ab': { state: 'b,a', ds: 'DS-NB', color: '0,0,0' }, 'nb--a': { state: 'a', ds: 'DS-NB', color: '0,0,0' }, 'nb--b': { state: 'b', ds: 'DS-NB', color: '0,0,0' } });
  const r = compare(root, ['DS-NB']);
  check('UI-WEB-270 UI-WEB-224 an element with no base state: UNCOMPOSABLE-COMBINATION with EMBED-NO-BASE', lines(r).includes('UNCOMPOSABLE-COMBINATION DS-NB a,b EMBED-NO-BASE DS-NB a,b'), out(r));
  const tags = adopted();
  put(tags, `${TOG}/design/samples/pressed.html`, page('DS-TOG@1', 'tog', ' title="p"', 'section'));
  storybook(tags, Object.assign({}, SINGLES, COMBO_STORIES));
  const t = compare(tags, ['DS-TOG']);
  check('UI-WEB-270 UI-WEB-241 a named state whose root tag differs from the base root: UNCOMPOSABLE-COMBINATION with EMBED-SOURCE-UNPARSABLE and the sample of the named state',
    lines(t).some((l) => l.startsWith(`UNCOMPOSABLE-COMBINATION DS-TOG secondary,pressed EMBED-SOURCE-UNPARSABLE DS-TOG secondary,pressed ${TOG}/design/samples/pressed.html `)) && !out(t).includes('\n\n'), out(t));
  const missing = adopted();
  put(missing, `${TOG}/design/samples/secondary.html`, '<!doctype html>\n<div class="tog">no tag</div>\n');
  const m = compare(missing, ['DS-TOG']);
  check('UI-WEB-270 UI-WEB-241 a sample with no root element is the reason, on one line', lines(m).some((l) => l.startsWith('UNCOMPOSABLE-COMBINATION DS-TOG secondary,pressed EMBED-SOURCE-UNPARSABLE DS-TOG secondary,pressed ') && l.includes('no element of the file carries data-ds DS-TOG')), out(m));
}

// ---- UI-WEB-270: with several conflicts the reason names the one the composer reports first, and the others are not printed -------------------------------
{
  const both = { pressed: page('DS-TOG@1', 'tog', ' title="p"').replace('class="tog"', 'class="tog" data-k="1"'), loud: page('DS-TOG@1', 'tog', ' title="l"').replace('class="tog"', 'class="tog" data-k="2"') };
  const root = adopted({ samples: both });
  storybook(root, Object.assign({}, SINGLES, { 'tog--pl': { state: 'pressed,loud', color: '4,4,4' } }));
  eq('UI-WEB-270 two conflicts ( on the root, reported first, and the title of the label): one line, naming the first conflict the composer reports',
    'UNCOMPOSABLE-COMBINATION DS-TOG pressed,loud EMBED-STATE-CONFLICT DS-TOG pressed,loud attribute root data-k pressed loud', out(compare(root, ['DS-TOG'])));
}

// ---- UI-WEB-269: the scratch folder of a composed page is removed, whatever the renderer does ---------------------------------------------------------------
{
  const leftIn = (dir) => fs.readdirSync(dir).filter((n) => n.startsWith('ui-combination-'));
  for (const [what, env, status] of [['a run that renders it', {}, 0], ['a renderer that fails on it', { COMBINATION_RENDER_THROWS: '1' }, 1]]) {
    const root = adopted();
    const scratch = path.join(root, 'scratch-tmp');
    fs.mkdirSync(scratch);
    const r = compare(root, ['DS-TOG'], [], Object.assign({ TMPDIR: scratch, TEMP: scratch, TMP: scratch }, env));
    eq(`UI-WEB-269 ${what} ends with the exit code ${status}`, status, r.status);
    eq(`UI-WEB-269 ${what} leaves no ui-combination folder in the temp directory`, '', leftIn(scratch).join(' '));
  }
}

// ---- UI-WEB-273 UI-WEB-272: a string with a comma is a set, and a set with an empty name is undeclared as written ---------------------------------------------
const block273 = (async () => {
  const root = adopted();
  storybook(root, Object.assign({}, SINGLES, { 'tog--str': { state: 'secondary,pressed', color: 'of:secondary,pressed' } }));
  eq('UI-WEB-273 a string `secondary,pressed` is the combination: compared with its baseline, clean, N counting its sample and its story', 'ui-web-screenshots: OK (10 images)', out(compare(root, ['DS-TOG'])));
  for (const written of ['secondary,', ',', ',secondary', 'secondary,,pressed']) {
    const bad = adopted();
    storybook(bad, Object.assign({}, SINGLES, COMBO_STORIES, { 'tog--empty': { state: written, color: 'of:secondary' } }));
    const r = compare(bad, ['DS-TOG']);
    eq(`UI-WEB-273 UI-WEB-272 the set ${JSON.stringify(written)} is UNDECLARED-STATE with the value as written, and nothing else is reported`, `UNDECLARED-STATE ${STORY_FILE} DS-TOG ${written}`, out(r));
    eq(`UI-WEB-273 the set ${JSON.stringify(written)} fails the run, also with --release`, '1 1', `${r.status} ${compare(bad, ['DS-TOG'], ['--release']).status}`);
    check(`UI-WEB-273 the set ${JSON.stringify(written)} is compared with nothing: no image of that story`, !listing(path.join(bad, 'result')).some((f) => f.includes('tog--empty')), listing(path.join(bad, 'result')).join(' '));
  }
  // the accessibility gate does not check it
  const a = world();
  storybook(a, { 'tog--empty': { state: 'secondary,', color: '0,0,0' } });
  put(a, 'elements.txt', 'DS-TOG\n');
  const log = [];
  const result = await gate.runScan({ root: a, elements: path.join(a, 'elements.txt'), out: path.join(a, 'out'), storybook: 'storybook-static', release: false }, async () => ({
    async openStory(id) { const d = JSON.parse(fs.readFileSync(path.join(a, 'storybook-static', `${id}.story.json`), 'utf8')); return { ds: d.ds, state: d.state }; },
    async checkStory() { log.push('check'); return null; },
    takeBlocked() { return []; },
    async close() {},
  }));
  eq('UI-WEB-273 UI-WA-2 a set with an empty name is not checked by the accessibility gate', '', log.join(' '));
  check('UI-WEB-273 the gate reports no finding for it, only the states that have no story', result.lines.every((l) => l.startsWith('MISSING-STORY')), result.lines.join('\n'));
})();

// ---- UI-WEB-62: the debt line of a combination ------------------------------------------------------------------------------------------------------------
{
  const root = adopted({ version: 2, declared: 1 });
  storybook(root, Object.assign({}, SINGLES, COMBO_STORIES, { 'tog--sp-b': { state: 'secondary,pressed', color: '1,2,3' } }));
  const r = compare(root, ['DS-TOG']);
  eq('UI-WEB-62 UI-WEB-269 a MISMATCH of a combination story of a component that declares an older version is the non-failing DEBT-MISMATCH with the token (and the run is clean)',
    `DEBT-MISMATCH ${COMPONENT} DS-TOG@1 secondary,pressed, current version is 2\nui-web-screenshots: OK (12 images)`, out(r));
  eq('UI-WEB-62 a run with debt lines only exits 0', 0, r.status);
  const release = compare(root, ['DS-TOG'], ['--release']);
  eq('UI-WEB-62 with --release it is a failing MISMATCH', `MISMATCH ${COMPONENT} DS-TOG secondary,pressed`, out(release));
  eq('UI-WEB-62 with --release exit 1', 1, release.status);
}

// ---- UI-WA-2: the accessibility gate -----------------------------------------------------------------------------------------------------------------------
(async () => {
  await block273;
  const root = world();
  storybook(root, Object.assign({}, SINGLES, COMBO_STORIES, { 'tog--bad': { state: 'ghost,secondary', color: '0,0,0' }, 'tog--str': { state: 'secondary,secondary', color: '0,0,0' } }));
  put(root, 'elements.txt', 'DS-TOG\n');
  const log = [];
  const driver = async () => {
    let current = null;
    return {
      async openStory(id) {
        current = id;
        const data = JSON.parse(fs.readFileSync(path.join(root, 'storybook-static', `${id}.story.json`), 'utf8'));
        return { ds: data.ds, state: data.state };
      },
      async checkStory(ds) {
        log.push(`check ${current} ${ds}`);
        return { violations: [{ rule: 'image-alt', target: 'img' }].slice(0, current === 'tog--sp-b' ? 1 : 0), raw: { violations: [], incomplete: [] }, keyboard: { unreachable: [], notVisible: [], trap: null, cutOff: null, focusEscaped: null, escapeNotClosed: null, empty: false, dialogMissing: false } };
      },
      takeBlocked() { return []; },
      async close() {},
    };
  };
  const result = await gate.runScan({ root, elements: path.join(root, 'elements.txt'), out: path.join(root, 'out'), storybook: 'storybook-static', release: false }, driver);
  eq('UI-WA-2 UI-WEB-267 the combination stories are checked like state stories (one per story), the undeclared one is not, and a set of one distinct name is that state',
    ['check tog--default', 'check tog--loud', 'check tog--pressed', 'check tog--secondary', 'check tog--sp-a', 'check tog--sp-b', 'check tog--sp-c', 'check tog--str'].join(','),
    log.map((l) => l.replace(/ DS-TOG$/, '')).sort().join(','));
  eq('UI-WA-2 UI-WEB-268 a finding of a combination story names the token, whatever order the story wrote', `AXE ${COMPONENT} DS-TOG secondary,pressed image-alt img`, result.lines.join('\n'));
  eq('UI-WA-2 every story checked is counted', 8, result.count);
  check('UI-WA-2 the raw result of a combination is kept under the token', fs.existsSync(path.join(root, 'out/axe/src/tog/tog.tsx/DS-TOG/secondary,pressed.json')), fs.readdirSync(path.join(root, 'out/axe/src/tog/tog.tsx/DS-TOG')).join(' '));
  // a combination story covers no state: the missing story of a state is still reported
  const noStory = world();
  storybook(noStory, Object.assign({}, SINGLES, COMBO_STORIES));
  fs.rmSync(path.join(noStory, 'storybook-static', 'tog--loud.story.json'));
  const index = JSON.parse(fs.readFileSync(path.join(noStory, 'storybook-static/index.json'), 'utf8'));
  delete index.entries['tog--loud'];
  put(noStory, 'storybook-static/index.json', index);
  put(noStory, 'elements.txt', 'DS-TOG\n');
  const second = await gate.runScan({ root: noStory, elements: path.join(noStory, 'elements.txt'), out: path.join(noStory, 'out'), storybook: 'storybook-static', release: false }, driver);
  eq('UI-WA-2 UI-WEB-269 a combination story is no story of a state: MISSING-STORY of a state is still reported, and a combination has none', `MISSING-STORY ${COMPONENT} DS-TOG loud`, second.lines.filter((l) => l.startsWith('MISSING-STORY')).join('\n'));

  // ---- UI-WEB-123 UI-ANG-39 UI-WEB-267 UI-WEB-127: the preview templates (the web one and its Angular copy) ---------------------------------------------------
  for (const [name, file] of [['web', 'stack/ui-web/templates/storybook-preview.ts'], ['Angular', 'stack/angular/templates/storybook-preview.ts']]) {
    const decorate = decoratorOf(readText(path.join(fx.repo, ...file.split('/'))));
    const label = `UI-WEB-123 UI-ANG-39 the ${name} template`;
    eq(`${label} copies an array \`state\` as its names joined by a comma, in the order written`, 'DS-TOG|secondary,pressed', ((a) => `${a['data-ui-web-ds']}|${a['data-ui-web-state']}`)(decorate({ ds: 'DS-TOG', state: ['secondary', 'pressed'] })));
    eq(`${label} does not reorder: the readers normalise`, 'pressed,secondary', decorate({ ds: 'DS-TOG', state: ['pressed', 'secondary'] })['data-ui-web-state']);
    eq(`${label} copies a string \`state\` as before`, 'pressed', decorate({ ds: 'DS-TOG', state: 'pressed' })['data-ui-web-state']);
    eq(`${label} copies an array of one name as that name`, 'pressed', decorate({ ds: 'DS-TOG', state: ['pressed'] })['data-ui-web-state']);
    eq(`${label} removes the attribute for an empty array`, undefined, decorate({ ds: 'DS-TOG', state: [] }, { 'data-ui-web-state': 'old' })['data-ui-web-state']);
    eq(`${label} removes the attribute for an array holding a name that is no string`, undefined, decorate({ ds: 'DS-TOG', state: ['pressed', 3] }, { 'data-ui-web-state': 'old' })['data-ui-web-state']);
    eq(`${label} reads no array in a story with \`screen\` and no \`ds\` (UI-WEB-127)`, undefined, decorate({ screen: 'src/features/home', state: ['a', 'b'] }, { 'data-ui-web-state': 'old' })['data-ui-web-state']);
    eq(`${label} copies a string \`state\` of a screen story as before`, 'empty', decorate({ screen: 'src/features/home', state: 'empty' })['data-ui-web-state']);
    eq(`${label} removes the state of a story with neither \`ds\` nor \`screen\``, undefined, decorate({ state: ['a', 'b'] }, { 'data-ui-web-state': 'old' })['data-ui-web-state']);
  }


  // ---- UI-WEB-469 UI-WEB-467: the composer reads an optional entry (an entry on an element that lacks the attribute) that only the base sample marks ------------
  {
    const sample = (cls, mark) => page('DS-TOG@1', cls, '').replace('<span class="tog-label">', `<span class="tog-label"${mark}>`);
    const root = world({ samples: { default: sample('tog', ' data-ds-text="tip@title"'), secondary: sample('tog tog-secondary', ''), pressed: sample('tog tog-pressed', '') } });
    const compose = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-combination.cjs')).createComposer(root, require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs')).readPalette(root).elements);
    const composed = compose('DS-TOG', ['secondary', 'pressed']);
    eq('UI-WEB-469 the composition of two states whose samples lack the optional entry that the base marks is composed, not refused', undefined, composed.refused);
    check('UI-WEB-469 UI-WEB-467 the composed page has the classes of both states and keeps the entry of the base, which no state sample removes', composed.html.includes('class="tog tog-secondary tog-pressed"') && composed.html.includes('data-ds-text="tip@title"'), composed.html);
  }

  // ---- UI-WEB-603 UI-WEB-605 UI-WEB-608: the composer reads `ownedAttributes` as the instance composer does ---------------------------------------------
  {
    const spec = (root, names) => {
      const file = path.join(root, ...`${TOG}/design/tog.json`.split('/'));
      fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), ownedAttributes: names }));
    };
    const sample = (cls, attrs) => page('DS-TOG@1', cls, '').replace(`class="${cls}"`, `class="${cls}"${attrs}`);
    const samples = { secondary: sample('tog tog-secondary', ' data-x="s"'), pressed: sample('tog tog-pressed', ' data-x="p"') };
    const composer = (root) => require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-combination.cjs')).createComposer(root, require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs')).readPalette(root).elements);
    const listed = world({ samples });
    spec(listed, ['data-x']);
    eq('UI-WEB-603 UI-WEB-605 two states that differ at a listed attribute of the root compose without a conflict', undefined, composer(listed)('DS-TOG', ['secondary', 'pressed']).refused);
    check('UI-WEB-605 without the key the same states conflict', String(composer(world({ samples }))('DS-TOG', ['secondary', 'pressed']).refused).startsWith('EMBED-STATE-CONFLICT '));
    const refused = world({ samples });
    spec(refused, ['hidden']);
    check('UI-WEB-608 an element with a refused listed name has no usable sample for a combination', /^EMBED-SOURCE-UNPARSABLE DS-TOG secondary,pressed .* owned attribute "hidden" is refused for DS-TOG/.test(String(composer(refused)('DS-TOG', ['secondary', 'pressed']).refused)));
  }

  finish('combination stories: the token, the baseline, the comparison, the findings, the accessibility gate and the preview templates');
})();
