// tests/lib/ui-board-combination-cases.cjs — the cases of tests/ui-board-combinations.test.sh (Task #1261; facts UI-BRD-86 to UI-BRD-89 and the
// facts they extend: UI-BRD-7, UI-BRD-10, UI-BRD-24, UI-BRD-25, UI-BRD-26, UI-BRD-35, UI-BRD-46, UI-BRD-80): the board generator
// stack/ui/tooling/ui-board.cjs is RUN, over a stand-in Storybook index with the headless browser replaced by tests/lib/ui-board-browser-stub.cjs,
// on the fixture project of the combination stories (tests/lib/combination-world.cjs: a toggle with the states `default` (the base state),
// `secondary`, `pressed` and `loud`, the last two in conflict). A web element lists after its states one button per combination its stories
// name, previews it by its first story and shows its composed sample as the second view; a refused composition is one line and no failure; a
// board with no combination story is written as before; an incremental build gives the output of a full one. Node core only, plus `git` on PATH
// for the incremental cases. No real browser (the page script is run against stand-ins; the real browser cases are
// tests/lib/ui-board-combination-browser-cases.cjs).

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const { check, eq, tmp, put, finish, readText } = require('./ui-assert.cjs');
const { TOG, NB, world } = require('./combination-world.cjs');
const { stackDir } = require('./ui-layers.cjs');

const REPO = path.join(__dirname, '..', '..');
const SCRIPT = path.join(stackDir(), 'ui', 'tooling', 'ui-board.cjs');
const STUB = path.join(__dirname, 'ui-board-browser-stub.cjs');
const TIME = '2026-12-02T10:20:30Z';
const REPORTER_TEXT = readText(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-board-reporter.js'));
const REPORTER_ELEMENT = `<script data-ui-board-reporter>\n${REPORTER_TEXT.replace(/\n+$/, '')}\n</script>\n`;

const TOG_FILE = 'src/tog/tog.stories.tsx';
const NB_FILE = 'src/nb/nb.stories.tsx';
const GIT_ENV = Object.assign({}, process.env, {
  GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_CONFIG_GLOBAL: path.join(__dirname, 'no-such-gitconfig'), GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0',
});
function git(cwd, ...args) {
  const r = cp.spawnSync('git', args, { cwd, encoding: 'utf8', env: GIT_ENV });
  if (r.error || r.status !== 0) throw new Error(`git ${args.join(' ')} in ${cwd}: ${r.error ? r.error.message : r.stderr}`);
  return r.stdout.trim();
}
const commitAll = (repo, message) => { git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', message); };

const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
function snap(dir, skip) {
  const out = {};
  const visit = (rel) => {
    for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === '' ? d.name : `${rel}/${d.name}`;
      if (d.isDirectory()) visit(child); else if (!(skip || []).includes(child)) out[child] = hash(fs.readFileSync(path.join(dir, child)));
    }
  };
  visit('');
  return JSON.stringify(Object.entries(out).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const encSeg = (p) => p.split('/').map(encodeURIComponent).join('/');
const relUrl = (from, to) => encSeg(path.posix.relative(path.posix.dirname(from), to));
const statesOf = (html) => [...html.matchAll(/<button type="button" data-state-button aria-pressed="(?:true|false)">([^<]*)<\/button>/g)].map((m) => decode(m[1]));
const pressedOf = (html) => [...html.matchAll(/data-state-button aria-pressed="(true|false)"/g)].map((m) => m[1]);
const frames = (html) => [...html.matchAll(/<iframe data-src="([^"]*)" title="([^"]*)"/g)].map((m) => [decode(m[1]), decode(m[2])]);
const panelsOf = (html) => [...html.matchAll(/<div data-state-panel((?: data-platform="\w+")?)( hidden)?>\n([\s\S]*?)\n<\/div>(?=\n<div data-state-panel|\n<\/section>)/g)]
  .map((m) => ({ hidden: m[2] !== undefined, html: m[3] }));
const storyUrl = (from, id) => `${relUrl(from, 'storybook/iframe.html')}?id=${id}&viewMode=story`;

// Writes the stand-in Storybook: the index with the given story ids (a story file each, `file(id)`), and the files a copy keeps.
function writeStorybook(root, ids, file) {
  const entries = {};
  ids.forEach((id, i) => { entries[`e${i}`] = { id, type: 'story', name: id, importPath: `./${file(id)}` }; });
  put(root, 'sb/index.json', { v: 5, entries });
  put(root, 'sb/iframe.html', '<!doctype html><title>storybook</title>\n');
}
const fileOf = (id) => (id.startsWith('nb') ? NB_FILE : TOG_FILE);

// One run of the board with the stub browser answering `stories`; the board is built into <root>/ui-board.
function board(root, stories, ...extra) {
  fs.rmSync(path.join(root, 'ui-board'), { recursive: true, force: true });
  const file = path.join(tmp('ui-board-combination-stub'), 'stub.json');
  fs.writeFileSync(file, JSON.stringify({ stories }));
  const r = cp.spawnSync(process.execPath, ['--require', STUB, SCRIPT, '--root', root, 'build', '--build-time', TIME, '--storybook', 'sb', ...extra],
    { encoding: 'utf8', cwd: root, env: Object.assign({}, process.env, { UI_BOARD_STUB: file, GIT_CONFIG_GLOBAL: GIT_ENV.GIT_CONFIG_GLOBAL }) });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, out: path.join(root, 'ui-board') };
}
// The modules a build loads, in order: a probe required before the board records each `require` request of the process.
function loadedBy(root, stories) {
  const dir = tmp('ui-board-combination-probe');
  const log = path.join(dir, 'loads.txt');
  const probe = path.join(dir, 'probe.cjs');
  fs.writeFileSync(probe, `const M = require('module'); const fs = require('fs'); const load = M._load; M._load = function (request, ...rest) { fs.appendFileSync(process.env.UI_PROBE_LOG, request + '\\n'); return load.call(this, request, ...rest); };\n`);
  const file = path.join(dir, 'stub.json');
  fs.writeFileSync(file, JSON.stringify({ stories }));
  const r = cp.spawnSync(process.execPath, ['--require', probe, '--require', STUB, SCRIPT, '--root', root, 'build', '--build-time', TIME, '--storybook', 'sb'],
    { encoding: 'utf8', cwd: root, env: Object.assign({}, process.env, { UI_BOARD_STUB: file, UI_PROBE_LOG: log, GIT_CONFIG_GLOBAL: GIT_ENV.GIT_CONFIG_GLOBAL }) });
  return { status: r.status, loads: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n') : [] };
}
const pageOf = (out, entity) => fs.readFileSync(path.join(out, 'entities', ...`${entity}.html`.split('/')), 'utf8');
const STATE_STORIES = {
  'tog--default': { ds: 'DS-TOG', state: 'default' },
  'tog--secondary': { ds: 'DS-TOG', state: 'secondary' },
  'tog--pressed': { ds: 'DS-TOG', state: 'pressed' },
  'tog--loud': { ds: 'DS-TOG', state: 'loud' },
  'nb--a': { ds: 'DS-NB', state: 'a' },
};
const setup = (stories) => {
  const root = world();
  writeStorybook(root, Object.keys(stories), fileOf);
  return root;
};

const FROM = `entities/${TOG}.html`;
const TOKEN = 'secondary,pressed';
const COMPOSED = `composed/${TOG}/${TOKEN}.html`;

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-86 to UI-BRD-88: listed after the states, previewed by its first story, composed sample as the second view
// ---------------------------------------------------------------------------------------------------------------------------
{
  const STORIES = Object.assign({}, STATE_STORIES, {
    // two writings of one set, the later id naming it in the other order: one button, the first story by id is shown
    // (the first by id writes the order of the element, the second the other: the second must not replace the first)
    'tog-b--combo': { ds: 'DS-TOG', state: 'pressed,secondary' },
    'tog-a--combo': { ds: 'DS-TOG', state: 'secondary,pressed' },
    // a refused composition: both states set the same attribute
    'tog--conflict': { ds: 'DS-TOG', state: 'loud,pressed' },
    // never listed: an undeclared name, an empty name, a set of one distinct name, a story of another element
    'tog--ghost': { ds: 'DS-TOG', state: 'secondary,ghost' },
    'tog--empty': { ds: 'DS-TOG', state: 'secondary,' },
    'tog--comma': { ds: 'DS-TOG', state: ',' },
    // an empty name between two declared ones is not reduced to the two (UI-WEB-273)
    'tog--mid': { ds: 'DS-TOG', state: 'default,,loud' },
    'tog--single': { ds: 'DS-TOG', state: 'pressed,pressed' },
    'nb--combo': { ds: 'DS-NB', state: 'a,b' },
  });
  const root = setup(STORIES);
  const r = board(root, STORIES);
  const page = pageOf(r.out, TOG);
  eq('UI-BRD-88 UI-BRD-46 a board with combination stories, one of them refused, exits 0', 0, r.status);
  eq('UI-BRD-88 UI-BRD-3 and prints nothing but its one line, the one of a board with no combination story, nothing for the refusal', board(setup(STATE_STORIES), STATE_STORIES).stdout, r.stdout);
  check('UI-BRD-3 that line is the one line of the entity count', /^ui-board: wrote \d+ entities\n$/.test(r.stdout), r.stdout);
  eq('UI-BRD-88 and nothing on standard error', '', r.stderr);

  // (a) the listing: the states, then the combinations in byte order of the token, one button for two writings of one set
  eq('UI-BRD-86 UI-BRD-7 the switcher lists the states, then one button per combination named, by token, in byte order of the token',
    JSON.stringify(['default', 'secondary', 'pressed', 'loud', 'pressed,loud', 'secondary,pressed']), JSON.stringify(statesOf(page)));
  eq('UI-BRD-7 the first state is the pressed button', JSON.stringify(['true', 'false', 'false', 'false', 'false', 'false']), JSON.stringify(pressedOf(page)));
  const panels = panelsOf(page);
  // a panel that is not there is an empty one, so that a board without the combinations fails the cases below instead of crashing them
  const panel = (i) => panels[i] || { hidden: false, html: '' };
  eq('UI-BRD-7 one panel per button, only the first shown', JSON.stringify([false, true, true, true, true, true]), JSON.stringify(panels.map((p) => p.hidden)));
  eq('UI-BRD-86 the element of the other story (nb) lists its own combination only: a,b names a state that nb declares and is listed there', JSON.stringify(['a', 'b', 'a,b']), JSON.stringify(statesOf(pageOf(r.out, NB))));

  // (b) the preview and the second view of the combination
  const composedUrl = relUrl(FROM, COMPOSED);
  eq('UI-BRD-87 the story frame is the first story naming the combination by id (tog-a--combo), not the first listed or the last', JSON.stringify([
    [storyUrl(FROM, 'tog-a--combo'), `${TOG} ${TOKEN}`],
    [composedUrl, `${TOG} ${TOKEN} sample`],
  ]), JSON.stringify(frames(panel(5).html)));
  check('UI-BRD-26 UI-BRD-88 the second view is headed sample and the composed page is a file of the board', /<h4>sample<\/h4>/.test(panel(5).html) && fs.existsSync(path.join(r.out, ...COMPOSED.split('/'))));
  check('UI-BRD-88 the url of the composed page encodes the comma of the token', composedUrl.endsWith('/composed/src/ui/base/controls/tog/secondary%2Cpressed.html'), composedUrl);
  check('UI-BRD-25 a combination has no mockup line', !panel(5).html.includes('mockup, no component yet') && !panel(4).html.includes('mockup, no component yet'));
  // the composed page is read where it is, an absent one is an empty text that fails the cases below
  const composedPath = path.join(r.out, ...COMPOSED.split('/'));
  const composed = fs.existsSync(composedPath) ? fs.readFileSync(composedPath, 'utf8') : '';
  check('UI-BRD-88 the composed page holds the sample of the combination: the class of secondary on the root and the title of pressed on the label',
    composed.includes('<div data-ds="DS-TOG@1" class="tog tog-secondary"><span class="tog-label" title="p">Go</span></div>'), composed);
  check('UI-BRD-88 the page finds its stylesheet from the copied folder of the sample of the base state', composed.includes('<base href="../../../../../../files/src/ui/base/controls/tog/design/samples/">'));
  check('UI-BRD-35 UI-BRD-88 the page ends with the reporter of the board, the same bytes as every page of the board', composed.endsWith(REPORTER_ELEMENT) && !composed.slice(0, composed.length - REPORTER_ELEMENT.length).includes('data-ui-board-reporter'));
  check('UI-BRD-88 the stylesheet of the page is a copied file of the board', fs.existsSync(path.join(r.out, 'files', ...`${TOG}/design/tog.css`.split('/'))));
  // the composition is the one of the screenshot job: its page for the same set, with the file url of its scratch use put right for the board
  {
    const { createComposer } = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-combination.cjs'));
    const { readPalette } = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));
    const job = createComposer(root, readPalette(root).elements)('DS-TOG', ['secondary', 'pressed']);
    const asBoard = job.html.replace(/<base href="[^"]*">/, '<base href="../../../../../../files/src/ui/base/controls/tog/design/samples/">');
    eq('UI-BRD-88 the sample view is the composition of the screenshot job (UI-WEB-274), byte for byte, but for the base of its stylesheets and the reporter', asBoard + REPORTER_ELEMENT, composed);
  }

  // (c) a refused composition: the story, one visible line with the reason verbatim, no frame of the second view, no page, no failure
  const refused = panel(4).html;
  eq('UI-BRD-88 the refused combination shows its story and no second frame', JSON.stringify([[storyUrl(FROM, 'tog--conflict'), `${TOG} pressed,loud`]]), JSON.stringify(frames(refused)));
  eq('UI-BRD-88 and one visible line that is the reason of the composer, with no prefix and no position', '<p class="note">EMBED-STATE-CONFLICT DS-TOG pressed,loud attribute root.0 title pressed loud</p>', refused.slice(refused.indexOf('<p class="note">')));
  check('UI-BRD-88 the refused combination has no composed page and no heading of a second view', !fs.existsSync(path.join(r.out, 'composed', ...TOG.split('/'), 'pressed,loud.html')) && !refused.includes('<h4>'));

  // (d) not listed: an undeclared name, an empty name, a set of one distinct name; and no state is listed twice
  const names = statesOf(page);
  check('UI-BRD-86 UI-WEB-272 a set with a name the element does not declare is not listed', !names.some((n) => n.includes('ghost')));
  check('UI-BRD-86 UI-WEB-273 a set with an empty name is not listed, whether it is one name and a comma or only commas', !names.some((n) => n.endsWith(',') || n === ',') && !names.includes('default,loud'));
  check('UI-BRD-86 UI-WEB-267 a set of one distinct name adds no button: no state is listed twice', new Set(names).size === names.length && !names.includes('pressed,pressed'));
  check('UI-BRD-86 a combination no story names is not listed', !names.includes('secondary,loud') && !names.includes('default,secondary'));
  eq('UI-BRD-86 the page of an element lists no combination of another element', 0, statesOf(page).filter((n) => n === 'a,b').length);
  // the states keep their story and their sample: a combination story is not a state story (UI-BRD-24)
  eq('UI-BRD-24 UI-BRD-10 the first state is still previewed by its own story, then its sample', JSON.stringify([[storyUrl(FROM, 'tog--default'), `${TOG} default`], [relUrl(FROM, `files/${TOG}/design/samples/default.html`), `${TOG} default sample`]]), JSON.stringify(frames(panels[0].html)));
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-89 and UI-BRD-86: with no listed combination nothing is written differently; the order of the index does not matter
// ---------------------------------------------------------------------------------------------------------------------------
{
  const unlisted = Object.assign({}, STATE_STORIES, {
    'tog--ghost': { ds: 'DS-TOG', state: 'secondary,ghost' },
    'tog--empty': { ds: 'DS-TOG', state: 'secondary,' },
    'tog--single': { ds: 'DS-TOG', state: 'pressed,pressed' },
    'tog--screen': { screen: 'src/somewhere', state: 'secondary,pressed' },
  });
  const a = setup(STATE_STORIES);
  const b = setup(unlisted);
  const ra = board(a, STATE_STORIES);
  const rb = board(b, unlisted);
  eq('UI-BRD-89 both boards exit 0', '0 0', `${ra.status} ${rb.status}`);
  // the copied index differs by the extra entries; every other file is the same
  eq('UI-BRD-89 UI-BRD-16 stories that name no listed combination change no byte of the board', snap(ra.out, ['storybook/index.json']), snap(rb.out, ['storybook/index.json']));
  check('UI-BRD-89 and the board has no composed page for an element', !fs.existsSync(path.join(ra.out, 'composed')) && !fs.existsSync(path.join(rb.out, 'composed')));
  check('UI-BRD-89 a page with no combination has the buttons of its states only', JSON.stringify(statesOf(pageOf(ra.out, TOG))) === JSON.stringify(['default', 'secondary', 'pressed', 'loud']));

  // the readers of a combination and its composer are loaded at the first combination story only (UI-BRD-89: nothing changes for a page with none)
  const isReader = (m) => /ui-screenshots-core|ui-web-combination|ui-web-embed/.test(m);
  const none = loadedBy(setup(STATE_STORIES), STATE_STORIES);
  const some = loadedBy(setup(Object.assign({}, STATE_STORIES, { 'tog--combo': { ds: 'DS-TOG', state: 'secondary,pressed' } })), Object.assign({}, STATE_STORIES, { 'tog--combo': { ds: 'DS-TOG', state: 'secondary,pressed' } }));
  eq('UI-BRD-89 a build with no combination story loads neither the readers of a combination nor the composer', JSON.stringify([0, []]), JSON.stringify([none.status, none.loads.filter(isReader)]));
  check('UI-BRD-89 a build with a combination story loads the engine readers and the composer', some.status === 0 && some.loads.some((m) => /ui-screenshots-core/.test(m)) && some.loads.some((m) => /ui-web-combination/.test(m)), JSON.stringify(some.loads.filter(isReader)));

  // the order of the index (and so of the listing) is no input: the same stories in the reverse order give the same board
  const reversed = {};
  for (const id of Object.keys(unlisted).reverse()) reversed[id] = unlisted[id];
  const c = setup(reversed);
  writeStorybook(c, Object.keys(reversed), fileOf);
  const rc = board(c, reversed);
  eq('UI-BRD-16 UI-BRD-89 the order of the stories of the index changes no byte of the pages', snap(rb.out, ['storybook/index.json']), snap(rc.out, ['storybook/index.json']));
}

// UI-BRD-24, UI-WEB-267: a story whose state is a set of one distinct name is the story of that state, as the screenshot job reads it
{
  const only = Object.assign({}, STATE_STORIES, { 'tog--single': { ds: 'DS-TOG', state: 'pressed,pressed' } });
  delete only['tog--pressed'];
  const r = board(setup(only), only);
  const page = pageOf(r.out, TOG);
  const pressed = panelsOf(page)[2] || { html: '' };
  eq('UI-BRD-24 UI-WEB-267 the only story of a state, written as a set of one name, is that state\'s story and its frame', JSON.stringify([[storyUrl(FROM, 'tog--single'), `${TOG} pressed`], [relUrl(FROM, `files/${TOG}/design/samples/pressed.html`), `${TOG} pressed sample`]]), JSON.stringify(frames(pressed.html)));
  check('UI-BRD-25 UI-BRD-24 that state has no mockup line', !pressed.html.includes('mockup, no component yet'));
  eq('UI-BRD-86 UI-WEB-267 and the set adds no button', JSON.stringify(['default', 'secondary', 'pressed', 'loud']), JSON.stringify(statesOf(page)));
  // the first story by id wins between a plain and a one-name set
  const both = Object.assign({}, STATE_STORIES, { 'a--single': { ds: 'DS-TOG', state: ['pressed', 'pressed'].join(',') } });
  eq('UI-BRD-24 the first by id wins between a story of the state and a set of its one name', storyUrl(FROM, 'a--single'), frames((panelsOf(pageOf(board(setup(both), both).out, TOG))[2] || { html: '' }).html)[0][0]);
}

// A board with a combination named only by stories of a second element keeps the first element's page as it was
{
  const stories = Object.assign({}, STATE_STORIES, { 'nb--combo': { ds: 'DS-NB', state: 'b,a' } });
  const root = setup(stories);
  const r = board(root, stories);
  const plain = board(setup(STATE_STORIES), STATE_STORIES);
  eq('UI-BRD-89 the page of an element whose stories name no combination is the page it was, when another element has one', fs.readFileSync(path.join(plain.out, 'entities', ...`${TOG}.html`.split('/')), 'utf8'), pageOf(r.out, TOG));
  eq('UI-BRD-86 UI-WEB-268 the token is the names in the order of the element, whatever order the story wrote', JSON.stringify(['a', 'b', 'a,b']), JSON.stringify(statesOf(pageOf(r.out, NB))));
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-87, UI-BRD-80: the combination panel is a state panel for the width switch, and the width switch keeps it selected
// ---------------------------------------------------------------------------------------------------------------------------
{
  const STORIES = Object.assign({}, STATE_STORIES, { 'tog--combo': { ds: 'DS-TOG', state: 'secondary,pressed' } });
  const root = setup(STORIES);
  put(root, '.claude/ui-web.json', { viewport: '640x480', channelTolerance: 0, pixelTolerance: 0, boardWidths: [390, 1280] });
  const r = board(root, STORIES);
  const page = pageOf(r.out, TOG);
  const panels = panelsOf(page);
  eq('UI-BRD-80 UI-BRD-87 the panel of the combination is a state panel, after those of the states', 5, panels.length);
  eq('UI-BRD-80 UI-BRD-87 both frames of the combination open with no width of their own, like those of a state', JSON.stringify([null, null]), JSON.stringify([...(panels[4] || { html: '' }).html.matchAll(/<iframe data-src="[^"]*" title="[^"]*"(?: style="([^"]*)")?><\/iframe>/g)].map((m) => m[1] || null)));
  // the page script of the width switch, run against stand-in elements: it sets the width of every frame of every state panel, the
  // combination's included, and touches no panel or state button, so the selected combination stays selected
  const script = /<script>\n(\(function \(\) \{\n  var buttons = [\s\S]*?)\n<\/script>/.exec(page)[1];
  const buttons = [...page.matchAll(/data-board-width="(\d*)"/g)].map((m) => ({ v: m[1], pressed: null, handler: null, getAttribute() { return this.v; }, setAttribute(k, v) { this.pressed = v; }, addEventListener(e, h) { this.handler = h; } }));
  const frameEls = [...page.matchAll(/<iframe /g)].map(() => ({ style: { width: '' } }));
  const touched = [];
  const doc = { querySelectorAll: (sel) => { touched.push(sel); return sel === '[data-board-width]' ? buttons : frameEls; } };
  new Function('document', script)(doc);
  buttons.find((b) => b.v === '390').handler();
  eq('UI-BRD-80 UI-BRD-87 choosing a width sets it on every frame of the page, the story and the composed sample of the combination among them', JSON.stringify(Array(frameEls.length).fill('390px')), JSON.stringify(frameEls.map((f) => f.style.width)));
  check('UI-BRD-80 UI-BRD-87 the script reads frames below [data-state-panel] only and no state button or panel: the selected state is not its to change', touched.every((s) => s === '[data-board-width]' || s === '[data-state-panel] iframe'), JSON.stringify(touched));
  eq('UI-BRD-87 both frames of the combination are inside its [data-state-panel], which is hidden until chosen', JSON.stringify([2, true]), JSON.stringify([frames((panels[4] || { html: '' }).html).length, (panels[4] || {}).hidden]));
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-89: an incremental build of a story that starts or stops naming a combination, or changes its set, is the full build
// ---------------------------------------------------------------------------------------------------------------------------
{
  const CACHE = 'cache/story-map.json';
  const project = (stories) => {
    const root = world();
    put(root, '.gitignore', 'sb/\nui-board/\ncache/\n');
    writeStorybook(root, Object.keys(stories), fileOf);
    git(root, 'init', '-q');
    commitAll(root, 'base');
    return root;
  };
  const run = (root, stories, cache) => board(root, stories, ...(cache ? ['--story-cache', CACHE] : []));
  const BASE = {
    'tog--default': { ds: 'DS-TOG', state: 'default' },
    'tog--secondary': { ds: 'DS-TOG', state: 'secondary' },
    'tog-a--combo': { ds: 'DS-TOG', state: 'secondary,pressed' },
    'nb--a': { ds: 'DS-NB', state: 'a' },
  };
  const warm = project(BASE);
  eq('UI-BRD-89 the first build with a cache path exits 0', 0, run(warm, BASE, true).status);
  const cached = JSON.parse(fs.readFileSync(path.join(warm, ...CACHE.split('/')), 'utf8')).stories.find((s) => s[0] === 'tog-a--combo');
  eq('UI-BRD-89 UI-BRD-59 the story map keeps the state of a combination story as read', JSON.stringify(['element', 'DS-TOG', 'secondary,pressed']), JSON.stringify(cached[1]));

  // [what changes in the story file, the stories after]: a story that changes its set, one that stops naming a combination, one that starts
  const CHANGES = [
    ['a story that changes its set', { 'tog-a--combo': { ds: 'DS-TOG', state: 'pressed,loud' } }, ['default', 'secondary', 'pressed', 'loud', 'pressed,loud']],
    ['a story that stops naming a combination', { 'tog-a--combo': { ds: 'DS-TOG', state: 'pressed' } }, ['default', 'secondary', 'pressed', 'loud']],
    ['a story that starts naming a combination', { 'tog--secondary': { ds: 'DS-TOG', state: 'loud,pressed' } }, ['default', 'secondary', 'pressed', 'loud', 'pressed,loud', 'secondary,pressed']],
  ];
  for (const [what, edit, listed] of CHANGES) {
    const root = project(BASE);
    run(root, BASE, true);
    // the story file of the toggle changes; the stories of the other element are not looked up again
    fs.appendFileSync(path.join(root, ...TOG_FILE.split('/')), '// changed\n');
    commitAll(root, 'change the stories');
    const stories = Object.assign({}, BASE, edit);
    writeStorybook(root, Object.keys(stories), fileOf);
    const copy = tmp('ui-board-combination-copy');
    fs.rmSync(copy, { recursive: true, force: true });
    fs.cpSync(root, copy, { recursive: true });
    fs.rmSync(path.join(copy, 'ui-board'), { recursive: true, force: true });
    fs.rmSync(path.join(copy, 'cache'), { recursive: true, force: true });
    const inc = run(root, stories, true);
    const full = run(copy, stories, false);
    eq(`UI-BRD-89 ${what}: both builds exit 0`, '0 0', `${inc.status} ${full.status}`);
    eq(`UI-BRD-89 UI-BRD-54 ${what}: the incremental build says nothing about its cache`, '', inc.stderr);
    eq(`UI-BRD-89 ${what}: the page lists the buttons the changed stories name`, JSON.stringify(listed), JSON.stringify(statesOf(pageOf(inc.out, TOG))));
    eq(`UI-BRD-89 UI-BRD-54 ${what}: the incremental board is the full board, byte for byte`, snap(full.out), snap(inc.out));
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-PAL-38: a state with `noVisual` is in no combination of the board and no story that names it is shown
// ---------------------------------------------------------------------------------------------------------------------------
{
  const STORIES = Object.assign({}, STATE_STORIES, {
    'tog-a--combo': { ds: 'DS-TOG', state: 'secondary,pressed' },
    'tog-b--combo': { ds: 'DS-TOG', state: 'pressed,loud' },
    'tog-c--combo': { ds: 'DS-TOG', state: 'secondary,loud' },
  });
  const root = setup(STORIES);
  const spec = JSON.parse(readText(path.join(root, ...`${TOG}/design/tog.json`.split('/'))));
  spec.states = spec.states.map((s) => (s.name === 'pressed' ? { name: s.name, noVisual: true } : s));
  put(root, `${TOG}/design/tog.json`, spec);
  const r = board(root, STORIES);
  const page = pageOf(r.out, TOG);
  eq('UI-PAL-38 the board of an element with such a state is built', '0|', `${r.status}|${r.stderr}`);
  eq('UI-PAL-38 UI-BRD-86 a combination that names the state is not listed, the others are', JSON.stringify(['default', 'secondary', 'pressed', 'loud', 'secondary,loud']), JSON.stringify(statesOf(page)));
  const panel = (panelsOf(page)[2] || { html: '' }).html;
  eq('UI-PAL-38 the story of the build that names the state is not shown: its place is the one line', '<p class="note">no visual</p>', panel.trim());
}

finish('a web element lists the combinations its stories name after its states, previews each by its first story with its composed sample as the second view, shows a refused composition as one line, and changes nothing else');
