// tests/lib/ui-board-cases.cjs — the cases of tests/ui-board.test.sh (facts UI-BRD-1 to UI-BRD-3, UI-BRD-5 to UI-BRD-16, UI-BRD-32, UI-BRD-33, UI-BRD-77 to UI-BRD-85): the board
// generator stack/ui/tooling/ui-board.cjs is RUN on a fixture project (tests/lib/ui-board-fixture.cjs) of ten entities in neutral names, for
// the web and for React Native. The web board needs no browser: a state is a frame onto the copied sample. A React Native state is a
// frame onto a story of a Storybook build, which the cases stand in for with a directory that holds the index.json of such a build.
// Node core only. The CI jobs of the board are tests/ui-board-ci.test.sh.

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');
const os = require('os');
const { check, eq, tmp, put, run, finish, readText } = require('./ui-assert.cjs');
const fx = require('./ui-board-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const REPO = path.join(__dirname, '..', '..');
const SCRIPT = path.join(stackDir(), 'ui', 'tooling', 'ui-board.cjs');
const P = Object.fromEntries(Object.entries(fx.ENT).map(([k, e]) => [k, e.dir]));

// The build time of every build of these cases, so that two builds of one input are byte-identical (UI-BRD-16, UI-BRD-45); a case that
// tests the time itself passes its own --build-time or goes through boardClock.
const FIXED_TIME = '2026-12-02T10:20:30Z';
const withTime = (args) => (args[0] === 'build' && !args.includes('--build-time') ? [...args, '--build-time', FIXED_TIME] : args);
// Run in the root itself, so that a page that names the directory of the run names the fixture.
const board = (root, ...args) => run(SCRIPT, ['--root', root, ...withTime(args)], { cwd: root });
// The same run with the headless browser replaced by tests/lib/ui-board-browser-stub.cjs, which answers from `table` (its header says
// how). A web state read from a Storybook needs the browser, and a test of the board must not depend on one.
const STUB = path.join(__dirname, 'ui-board-browser-stub.cjs');
// `env` adds variables to the environment of the run (UI_RENDER_WORKERS, UI-LAY-8).
const boardStubEnv = (root, table, env, ...args) => {
  const file = path.join(tmp('ui-board-stub'), 'stub.json');
  fs.writeFileSync(file, JSON.stringify(table));
  const r = cp.spawnSync(process.execPath, ['--require', STUB, SCRIPT, '--root', root, ...withTime(args)], { encoding: 'utf8', cwd: root, env: Object.assign({}, process.env, env, { UI_BOARD_STUB: file }) });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};
const boardStub = (root, table, ...args) => boardStubEnv(root, table, {}, ...args);
const lines = (text) => text.split('\n').filter((l) => l !== '');
// Raw read: tool output and fixtures below a temp directory are compared as written, never normalised. A repository file
// is read with readText (LF whatever the checkout), the same way the tool reads it.
const readRaw = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
// The element the board adds at the end of a web state page and of a composed page (UI-BRD-35): the reporter file as it is.
const REPORTER_TEXT = readText(path.join(__dirname, '..', '..', 'stack', 'ui', 'tooling', 'ui-board-reporter.js'));
const REPORTER_ELEMENT = `<script data-ui-board-reporter>\n${REPORTER_TEXT.replace(/\n+$/, '')}\n</script>\n`;

// every file below a directory: relative path -> sha256, in byte order
function snap(dir) {
  const out = {};
  const visit = (rel) => {
    for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === '' ? d.name : `${rel}/${d.name}`;
      if (d.isDirectory()) visit(child);
      else out[child] = hash(fs.readFileSync(path.join(dir, child)));
    }
  };
  visit('');
  return Object.fromEntries(Object.entries(out).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

// a fresh fixture root and the board built from it; `edit(root)` changes the project before the build
function built(platform, args, edit) {
  const root = tmp(`ui-board-${platform}`);
  fx.build(root, platform);
  if (edit) edit(root);
  const out = path.join(root, 'ui-board');
  const r = board(root, 'build', ...(args || []));
  return { root, out, r };
}
const entityPage = (out, p) => readRaw(out, 'entities', ...`${p}.html`.split('/'));
const relUrl = (from, to) => path.posix.relative(path.posix.dirname(from), to);
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// the tree of a page, one line per node, two spaces per depth: `label` or `label [mark]`
function treeOf(html) {
  const nav = html.slice(html.indexOf('<nav>'), html.indexOf('</nav>'));
  const out = [];
  let depth = -1;
  for (const l of nav.split('\n')) {
    const opens = (l.match(/<ul>/g) || []).length;
    const closes = (l.match(/<\/ul>/g) || []).length;
    const m = /^<li><(?:span class="group"|a [^>]*)>([^<]*)<\/(?:span|a)>(?: <span class="mark">([^<]*)<\/span>)?/.exec(l);
    if (m !== null) out.push(`${'  '.repeat(depth)}${decode(m[1])}${m[2] ? ` ${decode(m[2]).startsWith("[") ? decode(m[2]) : `[${decode(m[2])}]`}` : ""}`);
    depth += opens - closes;
  }
  return out;
}
// the state buttons of the switcher of a page, in the order of the page
const statesOf = (html) => [...html.matchAll(/<button type="button" data-state-button aria-pressed="(?:true|false)">([^<]*)<\/button>/g)].map((m) => decode(m[1]));
const frames = (html) => [...html.matchAll(/<iframe data-src="([^"]*)" title="([^"]*)"/g)].map((m) => [decode(m[1]), decode(m[2])]);
// the lines of a `<section>` headed `Built from` or `Used in`: the text of each list item
function listOf(html, heading) {
  const at = html.indexOf(`<h2>${heading}</h2>`);
  const end = html.indexOf('</section>', at);
  return [...html.slice(at, end).matchAll(/<li>(.*)<\/li>/g)].map((m) => decode(m[1].replace(/<a href="[^"]*">([^<]*)<\/a>/g, '$1')))
    .concat(html.slice(at, end).includes('<p>none</p>') ? ['none'] : []);
}
const hrefsOf = (html, heading) => {
  const at = html.indexOf(`<h2>${heading}</h2>`);
  return [...html.slice(at, html.indexOf('</section>', at)).matchAll(/<a href="([^"]*)"/g)].map((m) => decode(m[1]));
};

// ---------------------------------------------------------------------------------------------------------------------------
// the web board
// ---------------------------------------------------------------------------------------------------------------------------
const web = built('web');
const ALL_PAGES = Object.keys(fx.ENT).map((k) => P[k]);

// UI-BRD-1, UI-BRD-3, UI-BRD-85: one command, one last line, the board is a tree of static files that opens from file://
{
  eq('UI-BRD-1 UI-BRD-3 build exits 0', 0, web.r.status);
  eq('UI-BRD-3 the last line and the only line of a clean build', 'ui-board: wrote 10 entities\n', web.r.stdout);
  eq('UI-BRD-1 nothing on standard error', '', web.r.stderr);
  check('UI-BRD-1 the default output directory is ui-board below the root', fs.existsSync(path.join(web.out, 'index.html')));
  const everything = snap(web.out);
  const html = Object.keys(everything).filter((f) => f.endsWith('.html') && !f.startsWith('files/'));
  const boardPages = html.filter((f) => f === 'index.html' || f.startsWith('entities/'));
  const scripts = boardPages.map((f) => [...readRaw(web.out, f).matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)]);
  check('UI-BRD-85 every page of the board carries exactly one script element, inline, with no src', boardPages.length === 11 && scripts.every((m) => m.length === 1 && m[0][1].trim() === ''), boardPages.join());
  check('UI-BRD-85 UI-BRD-32 it is the one page script: the same text on every page', scripts[0][0][2].length > 100 && new Set(scripts.map((m) => m[0][2])).size === 1);
  check('UI-BRD-85 UI-BRD-16 UI-BRD-32 the page script names no entity, no path of the board and no state or width of a page', !/ui-board\/|entities\/|src\/|default|1280|390/.test(scripts[0][0][2]));
  check('UI-BRD-85 a composed page and a copied sample carry no board script', html.filter((f) => !boardPages.includes(f)).every((f) => !readRaw(web.out, f).includes('sessionStorage')) && html.some((f) => f.startsWith('composed/')));
  check('UI-BRD-85 the pages load nothing over the network and use no absolute link',
    html.every((f) => !/(?:src|href)="(?:[a-z]+:)?\/\//i.test(readRaw(web.out, f))));
  check('UI-BRD-1 UI-BRD-16 a page names no absolute path of the machine', html.every((f) => !readRaw(web.out, f).includes(web.root)));
  check('UI-BRD-16 a page names neither the repository nor the temporary directory', html.every((f) => !readRaw(web.out, f).includes(REPO) && !readRaw(web.out, f).includes(os.tmpdir())));
  // writes only below the output directory: the project before and after is the same but for the output directory
  const before = tmp('ui-board-before');
  fx.build(before, 'web');
  const after = tmp('ui-board-after');
  fx.build(after, 'web');
  board(after, 'build', '--out', 'elsewhere/board');
  const tree = snap(after);
  const sources = Object.keys(snap(before));
  eq('UI-BRD-1 the project outside --out is untouched and --out is created below the root', JSON.stringify(sources), JSON.stringify(Object.keys(tree).filter((f) => !f.startsWith('elsewhere/'))));
  check('UI-BRD-1 --out names the directory the board lands in', fs.existsSync(path.join(after, 'elsewhere', 'board', 'index.html')));
}

// UI-BRD-3: exit 2 on a usage error, one message, nothing written, nothing on standard output
{
  const root = tmp('ui-board-usage');
  fx.build(root, 'web');
  const cases = [
    ['an unknown command', ['frobnicate']],
    ['no command', []],
    ['an unknown option', ['build', '--bogus']],
    ['a second command', ['build', 'stories']],
    ['--out without a value', ['build', '--out']],
    ['--storybook that is not a directory', ['build', '--storybook', 'no-such-dir']],
  ];
  for (const [what, args] of cases) {
    const r = board(root, ...args);
    eq(`UI-BRD-3 ${what} is exit 2`, 2, r.status);
    check(`UI-BRD-3 ${what}: one message on standard error, none on standard output`, r.stdout === '' && /^ui-board: .+\n$/.test(r.stderr), r.stderr);
  }
  check('UI-BRD-3 a usage error writes nothing', !fs.existsSync(path.join(root, 'ui-board')));
  check('UI-BRD-3 the message names the unknown option and the unknown command', board(root, 'build', '--bogus').stderr.includes('unknown option --bogus') && board(root, 'frobnicate').stderr.includes('unknown command frobnicate'));
  const r = run(SCRIPT, ['--root', path.join(root, 'nowhere'), 'build']);
  eq('UI-BRD-3 a --root that is not a directory is exit 2', 2, r.status);
  const old = tmp('ui-board-old');
  fx.build(old, 'web');
  fs.mkdirSync(path.join(old, 'design', 'palette'), { recursive: true });
  const o = board(old, 'build');
  eq('UI-BRD-3 a directory of the old layout under the root is exit 2', 2, o.status);
  check('UI-BRD-3 the message names the directory and nothing is written', o.stderr.includes('design/palette') && !fs.existsSync(path.join(old, 'ui-board')), o.stderr);
  const s = board(old, 'stories');
  eq('UI-BRD-3 UI-BRD-15 stories refuses the old layout too', 2, s.status);
}

// UI-BRD-2: the output directory is emptied and rewritten only when the script made it
{
  const root = tmp('ui-board-out');
  fx.build(root, 'web');
  put(root, 'notes/keep.txt', 'mine');
  const foreign = path.join(root, 'notes');
  const r = board(root, 'build', '--out', 'notes');
  eq('UI-BRD-2 a non-empty directory with no marker is refused with exit 2', 2, r.status);
  check('UI-BRD-2 the refusal writes nothing into it', JSON.stringify(Object.keys(snap(foreign))) === JSON.stringify(['keep.txt']) && readRaw(foreign, 'keep.txt') === 'mine');
  fs.mkdirSync(path.join(root, 'empty-dir'));
  eq('UI-BRD-2 an existing empty directory is accepted', 0, board(root, 'build', '--out', 'empty-dir').status);
  check('UI-BRD-2 a build writes the marker file .ui-board', fs.existsSync(path.join(root, 'empty-dir', '.ui-board')));
  // a rebuild with the marker removes what the first build wrote: an entity that is gone leaves no page behind
  put(root, 'empty-dir/stale.txt', 'old');
  fs.rmSync(path.join(root, ...P.toggle.split('/')), { recursive: true });
  eq('UI-BRD-2 a directory with the marker is rebuilt', 0, board(root, 'build', '--out', 'empty-dir').status);
  check('UI-BRD-2 the rebuild removes a stray file', !fs.existsSync(path.join(root, 'empty-dir', 'stale.txt')));
  check('UI-BRD-2 the rebuild removes the page of an entity that is gone', !fs.existsSync(path.join(root, 'empty-dir', 'entities', ...`${P.toggle}.html`.split('/'))));
  put(root, 'a-file', 'x');
  eq('UI-BRD-2 an --out that is a file is exit 2', 2, board(root, 'build', '--out', 'a-file').status);
  // never into the sources
  for (const [what, out] of [['the entity folder itself', P.button], ['a folder below it', `${P.button}/build`], ['its baselines folder', `${P.button}/design/baselines`], ['the design folder of an entity', `${P.field}/design`]]) {
    const before = Object.keys(snap(root)).length;
    const rr = board(root, 'build', '--out', out);
    eq(`UI-BRD-2 UI-SCB-2 --out inside ${what} is exit 2`, 2, rr.status);
    check(`UI-BRD-2 --out inside ${what} writes nothing`, Object.keys(snap(root)).length === before && !fs.existsSync(path.join(root, ...out.split('/'), '.ui-board')));
  }
  eq('UI-BRD-2 a folder next to an entity folder is no entity folder', 0, board(root, 'build', '--out', `${P.button}-board`).status);
  eq('UI-BRD-2 an --out that holds the root is exit 2', 2, board(root, 'build', '--out', '.').status);
  // even when the root holds a marker (a board once written there): the root is never emptied
  const marked = tmp('ui-board-marked');
  fx.build(marked, 'web');
  put(marked, '.ui-board', 'x');
  const keep = Object.keys(snap(marked)).length;
  eq('UI-BRD-2 an --out that holds the root is exit 2 also when the root holds the marker', 2, board(marked, 'build', '--out', '.').status);
  eq('UI-BRD-2 and nothing is removed', keep, Object.keys(snap(marked)).length);
}

// UI-BRD-5: index.html, one page per entity, the copied design files
{
  const files = snap(web.out);
  const pages = Object.keys(files).filter((f) => f.startsWith('entities/'));
  eq('UI-BRD-5 one page per entity at entities/<entity path>.html', JSON.stringify(ALL_PAGES.map((p) => `entities/${p}.html`).sort()), JSON.stringify(pages));
  const index = readRaw(web.out, 'index.html');
  check('UI-BRD-5 the index holds the tree and the count of each level',
    JSON.stringify(treeOf(index)) === JSON.stringify(treeOf(entityPage(web.out, P.home))) && ['base: 3', 'block: 3', 'screen: 3', 'layout: 1'].every((c) => index.includes(`<li>${c}</li>`)));
  const wanted = ['<a href="'];
  check('UI-BRD-5 every page holds the whole tree: a link to every page of an entity', ['index.html', ...ALL_PAGES.map((p) => `entities/${p}.html`)].every((rel) => {
    const html = readRaw(web.out, rel);
    return ALL_PAGES.every((p) => html.includes(`${wanted[0]}${relUrl(rel, `entities/${p}.html`)}"`));
  }));
  // the design files are byte copies at their repository paths
  put(web.root, 'design/tokens/palette.css', ':root{--a:1}\n');
  put(web.root, `${P.button}/design/baselines/default.png`, Buffer.from([137, 80, 78, 71]));
  put(web.root, 'design/baselines/x.png', Buffer.from([1, 2, 3]));
  put(web.root, `${P.button}/button.css`, '.outside{}\n');
  put(web.root, `${P.button}/design/binary.bin`, Buffer.from([0, 255, 13, 10, 7]));
  eq('UI-BRD-5 rebuild after adding files', 0, board(web.root, 'build').status);
  const again = snap(web.out);
  const copied = Object.keys(again).filter((f) => f.startsWith('files/')).map((f) => f.slice(6));
  const source = (rel) => fs.readFileSync(path.join(web.root, ...rel.split('/')));
  check('UI-BRD-5 UI-BRD-35 every copied file is a byte copy at its repository path, a web sample of a state with the reporter appended', copied.length > 0 && copied.every((rel) => again[`files/${rel}`] === hash(/\/design\/samples\/[^/]+\.html$/.test(rel) ? Buffer.concat([source(rel), Buffer.from(REPORTER_ELEMENT)]) : source(rel))));
  check('UI-BRD-5 the design folder of an entity and the design folder under the root are copied', copied.includes(`${P.button}/design/button.json`) && copied.includes('design/tokens/palette.css') && copied.includes(`${P.button}/design/binary.bin`));
  check('UI-BRD-5 no baselines folder is copied, of an entity or of the root', copied.every((rel) => !/(^|\/)baselines\//.test(rel)));
  check('UI-BRD-5 a file outside the design folders is not followed', !copied.includes(`${P.button}/button.css`));
  fs.rmSync(path.join(web.root, 'design'), { recursive: true });
  fs.rmSync(path.join(web.root, ...`${P.button}/design/binary.bin`.split('/')));
  fs.rmSync(path.join(web.root, ...`${P.button}/design/baselines`.split('/')), { recursive: true });
  fs.rmSync(path.join(web.root, ...`${P.button}/button.css`.split('/')));
}

// UI-BRD-6: the tree
{
  const expected = [
    'base', '  controls', '    button', '    icon', '  inputs', '    toggle',
    'blocks', '  forms', '    field', '    field-wide', '  profile', '    summary',
    'screens', '  gone [missing layout]', '    lost', '  main', '    main', '    home', '    settings',
  ];
  eq('UI-BRD-6 base by group, blocks by group or feature, screens by layout with the layout first, byte order below each', JSON.stringify(expected), JSON.stringify(treeOf(readRaw(web.out, 'index.html'))));
  const page = entityPage(web.out, P.settings);
  check('UI-BRD-6 each leaf links to the page of the entity and the open page is marked', page.includes('<a href="settings.html" aria-current="page">settings</a>') && page.includes('<a href="../../../app/layouts/main.html">main</a>'));
  // byte order, not locale order: an uppercase name sorts before a lowercase one
  const r = built('web', [], (root) => {
    fs.cpSync(path.join(root, ...P.icon.split('/')), path.join(root, 'src', 'ui', 'base', 'controls', 'Zed'), { recursive: true });
    fs.renameSync(path.join(root, 'src', 'ui', 'base', 'controls', 'Zed', 'design', 'icon.json'), path.join(root, 'src', 'ui', 'base', 'controls', 'Zed', 'design', 'Zed.json'));
    const doc = JSON.parse(readRaw(root, 'src/ui/base/controls/Zed/design/Zed.json'));
    doc.id = 'DS-ZED';
    doc.states = doc.states.map((s) => ({ name: s.name, sample: s.sample }));
    put(root, 'src/ui/base/controls/Zed/design/Zed.json', JSON.stringify(doc));
  });
  eq('UI-BRD-6 names are sorted in byte order (Zed before button)', JSON.stringify(['controls', '    Zed', '    button', '    icon']), JSON.stringify(treeOf(readRaw(r.out, 'index.html')).slice(1, 5).map((l, i) => (i === 0 ? l.slice(2) : l))));
}

// UI-BRD-7, UI-BRD-10: all resolved states in the passport order, each previewed once as a frame onto the copied sample
{
  const wide = entityPage(web.out, P.wide);
  eq('UI-BRD-7 the states of an entity that extends another: the inherited ones first, then its own', JSON.stringify(['default', 'error', 'wide']), JSON.stringify(statesOf(wide)));
  const from = `entities/${P.wide}.html`;
  eq('UI-BRD-7 UI-BRD-10 each state is one frame onto the copied sample of the entity it comes from',
    JSON.stringify([
      [relUrl(from, `files/${P.field}/design/samples/default.html`), `${P.wide} default`],
      [relUrl(from, `files/${P.field}/design/samples/error.html`), `${P.wide} error`],
      [relUrl(from, `files/${P.wide}/design/samples/wide.html`), `${P.wide} wide`],
    ]), JSON.stringify(frames(wide)));
  check('UI-BRD-7 the page states the level, the group and the id of a block', wide.includes('<dt>level</dt><dd>block</dd>') && wide.includes('<dt>group</dt><dd>forms</dd>') && wide.includes('<dt>id</dt><dd>DS-FIELD-WIDE</dd>'));
  check('UI-BRD-7 the page of a screen states its route', entityPage(web.out, P.home).includes('<dt>route</dt><dd>/home</dd>'));
  eq('UI-BRD-7 a passport order that is not alphabetical is kept (disabled follows default, both from the passport)', JSON.stringify(['default', 'disabled']), JSON.stringify(statesOf(entityPage(web.out, P.button))));
  const sample = `${P.field}/design/samples/default.html`;
  eq('UI-BRD-10 UI-BRD-35 the sample is shown as it is: the copy is the source and the reporter at its end', readRaw(web.root, sample) + REPORTER_ELEMENT, readRaw(web.out, 'files', ...sample.split('/')));
  const reorder = built('web', [], (root) => {
    const f = path.join(root, ...`${P.button}/design/button.json`.split('/'));
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    doc.states.reverse();
    fs.writeFileSync(f, JSON.stringify(doc));
  });
  eq('UI-BRD-7 the order follows the passport, never the name', JSON.stringify(['disabled', 'default']), JSON.stringify(statesOf(entityPage(reorder.out, P.button))));
  // UI-PAL-22, UI-PAL-24: a state that the entity drops is no state of it, so the page lists no button and no frame for it
  const dropped = built('web', [], (root) => {
    const f = path.join(root, ...`${P.wide}/design/field-wide.json`.split('/'));
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    doc.dropStates = ['error'];
    fs.writeFileSync(f, JSON.stringify(doc));
  });
  const droppedPage = entityPage(dropped.out, P.wide);
  eq('UI-PAL-24 UI-BRD-7 the board lists the resolved states of an entity, so no state that it drops', JSON.stringify(['default', 'wide']), JSON.stringify(statesOf(droppedPage)));
  eq('UI-PAL-24 UI-BRD-10 and no frame onto the sample of the dropped state', JSON.stringify([`${P.wide} default`, `${P.wide} wide`]), JSON.stringify(frames(droppedPage).map((x) => x[1])));
  eq('UI-PAL-24 the build with the key succeeds', 0, dropped.r.status);
}

// UI-BRD-8: built from and used in
{
  const home = entityPage(web.out, P.home);
  eq('UI-BRD-8 built from lists what the template uses, with the level', JSON.stringify([`${P.field} (block)`]), JSON.stringify(listOf(home, 'Built from')));
  eq('UI-BRD-8 the link of a line is the page of the other entity', JSON.stringify([relUrl(`entities/${P.home}.html`, `entities/${P.field}.html`)]), JSON.stringify(hrefsOf(home, 'Built from')));
  const field = entityPage(web.out, P.field);
  eq('UI-BRD-8 used in lists the entities whose template uses this one, sorted by path',
    JSON.stringify([`${P.main} (layout)`, `${P.lost} (screen)`, `${P.home} (screen)`].sort((a, b) => (a.split(' ')[0] < b.split(' ')[0] ? -1 : 1))), JSON.stringify(listOf(field, 'Used in')));
  eq('UI-BRD-8 built from of a base element is none when the template uses nothing', JSON.stringify(['none']), JSON.stringify(listOf(entityPage(web.out, P.icon), 'Built from')));
  eq('UI-BRD-8 used in of a screen that nothing uses is none unless its layout is listed', JSON.stringify([`${P.main} (layout) - layout of the screen`]), JSON.stringify(listOf(entityPage(web.out, P.settings), 'Used in')));
  eq('UI-BRD-8 the screens of a layout are listed in its used in, as the screens of the layout',
    JSON.stringify([`${P.home} (screen) - screen of the layout`, `${P.settings} (screen) - screen of the layout`]), JSON.stringify(listOf(entityPage(web.out, P.main), 'Used in')));
  eq('UI-BRD-8 a layout is built from the blocks of its template', JSON.stringify([`${P.field} (block)`]), JSON.stringify(listOf(entityPage(web.out, P.main), 'Built from')));
  eq('UI-BRD-8 a screen of a layout that has no entity has an empty used in', JSON.stringify(['none']), JSON.stringify(listOf(entityPage(web.out, P.lost), 'Used in')));
  // the template says it, not the passport
  const drift = built('web', [], (root) => {
    const f = path.join(root, ...`${P.home}/design/home.json`.split('/'));
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    doc.builtFrom = ['DS-SUMMARY'];
    fs.writeFileSync(f, JSON.stringify(doc));
  });
  eq('UI-BRD-8 built from follows the template, never the builtFrom of the passport', JSON.stringify([`${P.field} (block)`]), JSON.stringify(listOf(entityPage(drift.out, P.home), 'Built from')));
  // UI-STP-5, UI-STR-18: a layout block has `builtFrom: []` and its template uses nothing; the board builds and lists none
  const lay = built('web', [], (root) => {
    const f = path.join(root, ...`${P.wide}/design/field-wide.json`.split('/'));
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    doc.builtFrom = [];
    fs.writeFileSync(f, JSON.stringify(doc));
  });
  eq('UI-STP-5 UI-STR-18 the board builds a tree with a block whose builtFrom is empty: exit', 0, lay.r.status);
  eq('UI-STP-5 UI-STR-18 built from of a layout block is none', JSON.stringify(['none']), JSON.stringify(listOf(entityPage(lay.out, P.wide), 'Built from')));
}

// UI-BRD-9: the platform follows from the sample
{
  const r = built('web', [], (root) => {
    const f = path.join(root, ...`${P.toggle}/design/toggle.json`.split('/'));
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    put(root, `${P.toggle}/design/samples/default.txt`, 'text sample');
    doc.states[0].sample = `${P.toggle}/design/samples/default.txt`;
    fs.writeFileSync(f, JSON.stringify(doc));
  });
  eq('UI-BRD-9 a sample of another file kind never stops the build', 0, r.r.status);
  const page = entityPage(r.out, P.toggle);
  check('UI-BRD-9 it shows the line and a link to the copied file, and no frame', page.includes('<p>no preview for this file kind</p>') && frames(page).length === 0
    && hrefsOf(page, 'Built from').length === 0 && page.includes(`<a href="${relUrl(`entities/${P.toggle}.html`, `files/${P.toggle}/design/samples/default.txt`)}">`));
}

// UI-BRD-11: an entity with a problem, a sample the board cannot copy
{
  const r = built('web', [], (root) => {
    put(root, 'src/ui/base/controls/broken/design/broken.json', '{ "level": ');
    put(root, `${P.icon}/icon.sample.html`, '<p>outside</p>');
    const f = path.join(root, ...`${P.icon}/design/icon.json`.split('/'));
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    doc.states[0].sample = `${P.icon}/icon.sample.html`;
    fs.writeFileSync(f, JSON.stringify(doc));
  });
  eq('UI-BRD-3 UI-BRD-11 a broken entity does not stop the build: exit 0', 0, r.r.status);
  const out = lines(r.r.stdout);
  check('UI-BRD-3 one line per problem comes before the last line, in the form of the facts', out.length === 2 && /^ui-board: src\/ui\/base\/controls\/broken\/design\/broken\.json: \[malformed\] .+$/.test(out[0]) && out[1] === 'ui-board: wrote 11 entities', r.r.stdout);
  const page = entityPage(r.out, 'src/ui/base/controls/broken');
  check('UI-BRD-11 the page of the entity names the problem where the states would stand and shows no preview', /<h2>Problems<\/h2>\n<ul>\n<li>\[malformed\] /.test(page) && frames(page).length === 0 && !page.includes('<h2>States</h2>'));
  check('UI-BRD-11 its tree line is marked with the problem code', treeOf(readRaw(r.out, 'index.html')).includes('    broken [malformed]'));
  const icon = entityPage(r.out, P.icon);
  check('UI-BRD-11 a sample the board cannot copy shows sample missing with the pointer as written', icon.includes('<p class="note">sample missing</p>') && icon.includes(`<p>${P.icon}/icon.sample.html</p>`) && frames(icon).length === 0);
}

// UI-BRD-13, UI-BRD-14: a screen inside its layout
{
  const from = `entities/${P.home}.html`;
  const home = entityPage(web.out, P.home);
  eq('UI-BRD-13 each state of a screen is one frame onto its composed page', JSON.stringify([
    [relUrl(from, `composed/${P.home}/default.html`), `${P.home} default in ${P.main}`],
    [relUrl(from, `composed/${P.home}/empty.html`), `${P.home} empty in ${P.main}`],
  ]), JSON.stringify(frames(home)));
  const composed = readRaw(web.out, 'composed', ...P.home.split('/'), 'default.html');
  const layoutDir = `${P.main}/design/samples`;
  const base = relUrl(`composed/${P.home}/default.html`, `files/${layoutDir}`);
  const layoutText = readRaw(web.root, `${layoutDir}/default.html`);
  const inner = `<iframe src="${relUrl(`${layoutDir}/x`, `${P.home}/design/samples/default.html`)}" title="${P.home} default" style="width:100%;height:360px;border:0"></iframe>`;
  eq('UI-BRD-14 the composed page is the layout sample with the content of the marked element replaced by a frame, and a base element',
    layoutText.replace('<head>', `<head><base href="${base}/">`).replace('<p>placeholder</p>', inner).concat(REPORTER_ELEMENT), composed);
  eq('UI-BRD-13 the first resolved state of the layout is used: compact has no marker and is not the frame', false, composed.includes('compact'));
  const compactOnly = built('web', [], (root) => {
    const f = path.join(root, ...`${P.main}/design/main.json`.split('/'));
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    doc.states.reverse();
    fs.writeFileSync(f, JSON.stringify(doc));
  });
  check('UI-BRD-13 the order of the layout passport decides which state wraps the screens: with compact first, the marker is looked for in compact.html', compactOnly.r.stdout.includes('[slot-marker] 0 data-ui-slot markers in src/app/layouts/main/design/samples/compact.html, expected one') && !fs.existsSync(path.join(compactOnly.out, 'composed')));
  const layoutPage = entityPage(web.out, P.main);
  eq('UI-BRD-13 the page of a layout previews each state of the layout alone', JSON.stringify([
    [relUrl(`entities/${P.main}.html`, `files/${layoutDir}/default.html`), `${P.main} default`],
    [relUrl(`entities/${P.main}.html`, `files/${layoutDir}/compact.html`), `${P.main} compact`],
  ]), JSON.stringify(frames(layoutPage)));
  const lost = entityPage(web.out, P.lost);
  check('UI-BRD-13 a screen whose layout is missing is previewed alone with the line no layout',
    JSON.stringify(frames(lost)) === JSON.stringify([[relUrl(`entities/${P.lost}.html`, `files/${P.lost}/design/samples/default.html`), `${P.lost} default`]]) && lost.includes('<p class="note">no layout</p>')
    && !fs.existsSync(path.join(web.out, 'composed', ...P.lost.split('/'))));
  eq('UI-BRD-13 a layout that is there gives no no-layout line', false, home.includes('no layout'));

  // the marker rules
  const variants = [
    ['no marker', '<main><p>placeholder</p></main>', 0],
    ['two markers', '<main data-ui-slot="content"><p>a</p></main><section data-ui-slot="content"><p>b</p></section>', 2],
    ['a marker of the slot that holds blocks', '<main data-ui-slot="header"><p>a</p></main>', 0],
    ['a marker in a comment', '<!-- <main data-ui-slot="content">old</main> --><main><p>a</p></main>', 0],
    ['a marker in a script', '<script>var s = \'<main data-ui-slot="content">\';</script><main><p>a</p></main>', 0],
    ['a marker that is a void element', '<img data-ui-slot="content" src="x.png">', 0],
  ];
  for (const [what, body, count] of variants) {
    const r = built('web', [], (root) => put(root, `${layoutDir}/default.html`, `<!DOCTYPE html>\n<html>\n<body>\n${body}\n</body>\n</html>\n`));
    eq(`UI-BRD-14 ${what}: the build still exits 0`, 0, r.r.status);
    const out = lines(r.r.stdout);
    eq(`UI-BRD-14 ${what}: the line names the layout, the count and the sample, before the last line`, JSON.stringify([`ui-board: ${P.main}: [slot-marker] ${count} data-ui-slot markers in ${layoutDir}/default.html, expected one`, 'ui-board: wrote 10 entities']), JSON.stringify(out));
    const page = entityPage(r.out, P.home);
    check(`UI-BRD-14 ${what}: the page shows the layout state and the screen state side by side with the line no slot marker`,
      page.includes('<div class="pair">') && page.includes('<p class="note">no slot marker</p>') && frames(page).length === 4 && !fs.existsSync(path.join(r.out, 'composed', ...P.home.split('/'))));
  }
  const nested = built('web', [], (root) => put(root, `${layoutDir}/default.html`, '<html><head><title>t</title></head><body><main data-ui-slot="content"><main>inner</main><p>x</p></main><footer>end</footer></body></html>'));
  const nestedText = readRaw(nested.out, 'composed', ...P.home.split('/'), 'default.html');
  check('UI-BRD-14 the end tag of the marked element is the one that closes it: nested elements of the same name are replaced with it', nestedText.includes('<main data-ui-slot="content"><iframe ') && nestedText.includes('></iframe></main><footer>end</footer>') && !nestedText.includes('inner'), nestedText);
  eq('UI-BRD-14 a layout sample with one marker prints no slot line', 'ui-board: wrote 10 entities\n', web.r.stdout);
  const fragment = built('web', [], (root) => put(root, `${layoutDir}/default.html`, '<div data-ui-slot=\'content\'>x</div>\r\n<p>tail</p>\r\n'));
  const fragText = readRaw(fragment.out, 'composed', ...P.home.split('/'), 'default.html');
  check('UI-BRD-14 a fragment with no head gets one with the base element, a single-quoted marker counts, and the page has LF line ends', fragText.startsWith('<head><base href="') && fragText.includes('<div data-ui-slot=\'content\'><iframe ') && !fragText.includes('\r'), fragText);
}

// UI-BRD-6: an entry with no level of the four stands in a fourth branch
{
  const r = built('web', [], (root) => put(root, 'src/misc/thing/design/thing.json', '{ "level": "weird" }'));
  const tree = treeOf(readRaw(r.out, 'index.html'));
  eq('UI-BRD-6 an entry with no level stands in a fourth branch unplaced, after screens, marked with its problem code', JSON.stringify(['unplaced', '  thing [level-mismatch]']), JSON.stringify(tree.slice(-2)));
  eq('UI-BRD-6 the three branches stay in their order before it', JSON.stringify(['base', 'blocks', 'screens']), JSON.stringify(tree.filter((l) => /^[a-z]/.test(l)).slice(0, 3)));
  check('UI-BRD-6 a build without such an entry has no unplaced branch', !treeOf(readRaw(web.out, 'index.html')).includes('unplaced'));
  check('UI-BRD-6 the page of the unplaced entry exists and names the problem', /<li>\[level-mismatch\] /.test(entityPage(r.out, 'src/misc/thing')));
}

// UI-BRD-13: a screen is previewed alone with no layout when the sample of the layout cannot be shown
{
  const layoutDir = `${P.main}/design/samples`;
  const outside = built('web', [], (root) => {
    put(root, `${P.main}/main.sample.html`, '<main data-ui-slot="content"></main>');
    const f = path.join(root, ...`${P.main}/design/main.json`.split('/'));
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    doc.states[0].sample = `${P.main}/main.sample.html`;
    fs.writeFileSync(f, JSON.stringify(doc));
  });
  eq('UI-BRD-13 a layout whose first sample is not a copied file builds', 0, outside.r.status);
  const home = entityPage(outside.out, P.home);
  check('UI-BRD-13 the screen is previewed alone with the line no layout, and nothing is composed', (home.match(/<p class="note">no layout<\/p>/g) || []).length === 2 && frames(home).length === 2 && !fs.existsSync(path.join(outside.out, 'composed')));
  check('UI-BRD-11 the layout page shows sample missing for that state', entityPage(outside.out, P.main).includes(`<p>${P.main}/main.sample.html</p>`));
  const kinds = built('web', [], (root) => {
    put(root, `${layoutDir}/default.txt`, 'not a preview');
    const f = path.join(root, ...`${P.main}/design/main.json`.split('/'));
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    doc.states[0].sample = `${layoutDir}/default.txt`;
    fs.writeFileSync(f, JSON.stringify(doc));
  });
  const kindsHome = entityPage(kinds.out, P.home);
  check('UI-BRD-13 a layout sample of another file kind: the screen is previewed alone with no layout', (kindsHome.match(/<p class="note">no layout<\/p>/g) || []).length === 2 && !fs.existsSync(path.join(kinds.out, 'composed')));
}

// UI-BRD-2: an earlier board inside the root is never read as entities
{
  const root = tmp('ui-board-skip');
  fx.build(root, 'web');
  eq('UI-BRD-2 a first board in the root', 0, board(root, 'build').status);
  const second = board(root, 'build', '--out', 'other-board');
  eq('UI-BRD-2 UI-BRD-3 a second board while the first stands: the same ten entities and no problem line from the copied passports', 'ui-board: wrote 10 entities\n', second.stdout);
  check('UI-BRD-2 the stories command is not confused by it either', board(root, 'stories').stdout === 'ui-board: wrote 0 stories\n');
  fs.rmSync(path.join(root, 'ui-board', '.ui-board'));
  const third = board(root, 'build', '--out', 'third-board');
  check('UI-BRD-2 a directory without the marker is no board: its copied passports are read (and are no entities of the shapes)', third.status === 0 && /\[level-mismatch\]/.test(third.stdout), third.stdout);
}

// UI-BRD-35: the reporter is added at the end of every web sample of a state and of every composed page, the same bytes each time
{
  const endsWithOne = (text) => text.endsWith(REPORTER_ELEMENT) && text.split('data-ui-board-reporter').length === 2;
  const files = Object.keys(snap(web.out));
  const samples = files.filter((f) => /^files\/.*\/design\/samples\/[^/]+\.html$/.test(f));
  check('UI-BRD-35 the fixture has web samples to check', samples.length === 14, String(samples.length));
  check('UI-BRD-35 every copied web sample of a state ends with the one reporter element, the same bytes in each', samples.every((f) => endsWithOne(readRaw(web.out, f))));
  const composed = files.filter((f) => f.startsWith('composed/'));
  check('UI-BRD-35 every composed page ends with the one reporter element', composed.length === 3 && composed.every((f) => endsWithOne(readRaw(web.out, f))));
  check('UI-BRD-35 no other copied file and no page of the board carries a reporter', files.filter((f) => !samples.includes(f) && !composed.includes(f)).every((f) => !readRaw(web.out, f).includes('data-ui-board-reporter')));
  check('UI-BRD-35 the reporter element can be pasted inline: no closing-script or comment-open sequence inside it', !/<\/script|<!--/i.test(REPORTER_TEXT));
  // a sample the board does not copy for a state gets no reporter: a file next to the samples that no state names
  const extra = built('web', [], (root) => put(root, `${P.button}/design/samples/unused.html`, '<p>unused</p>\n'));
  check('UI-BRD-35 a copied html file that no state names is a byte copy', readRaw(extra.out, 'files', ...`${P.button}/design/samples/unused.html`.split('/')) === '<p>unused</p>\n');

  // the reporter run in a stand-in page: framed and not framed
  const vm = require('vm');
  const stage = (framed) => {
    const listeners = {};
    const posted = [];
    const parent = { postMessage: (m, target) => posted.push([m, target]) };
    const frameWindow = {};
    const frame = { contentWindow: frameWindow, style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
    const root = { scrollHeight: 100, clientHeight: 100, h: 100, getBoundingClientRect() { return { height: this.h }; } };
    const win = { addEventListener: (t, f) => { listeners[t] = f; } };
    win.parent = framed ? parent : win;
    const watched = [];
    function RO(cb) { this.observe = (el) => watched.push([cb, el]); }
    vm.runInNewContext(REPORTER_TEXT, { window: win, document: { documentElement: root, getElementsByTagName: () => [frame] }, ResizeObserver: RO });
    return { listeners, posted, frame, frameWindow, root, watched };
  };
  const out = stage(false);
  eq('UI-BRD-35 UI-BRD-37 in a page that is not framed the reporter registers nothing and posts nothing', JSON.stringify([[], [], 0]), JSON.stringify([Object.keys(out.listeners), out.posted, out.watched.length]));
  const fr = stage(true);
  fr.listeners.load();
  eq('UI-BRD-35 at load a framed page posts its content height in whole pixels to its parent', JSON.stringify([[{ type: 'ui-board-height', height: 100 }, '*']]), JSON.stringify(fr.posted));
  fr.root.h = 100.4;
  fr.watched[0][0]();
  eq('UI-BRD-35 a changed height is posted rounded up to whole pixels', 101, fr.posted[1][0].height);
  fr.watched[0][0]();
  eq('UI-BRD-35 an unchanged height is not posted again', 2, fr.posted.length);
  fr.root.scrollHeight = 700;
  fr.watched[0][0]();
  eq('UI-BRD-35 content that overflows the frame is reported at its scroll height', 700, fr.posted[2][0].height);
  fr.root.h = 0; fr.root.scrollHeight = 0; fr.root.clientHeight = 0;
  fr.watched[0][0]();
  eq('UI-BRD-35 a page that is not laid out (0 high, a hidden frame) posts nothing', 3, fr.posted.length);
  // a composed page: the report of the window inside its frame sizes that frame, then the page reports itself
  fr.root.h = 300; fr.root.scrollHeight = 300; fr.root.clientHeight = 300;
  fr.listeners.message({ source: fr.frameWindow, data: { type: 'ui-board-height', height: 250.2 } });
  eq('UI-BRD-35 the report of the window inside a frame sets the height of that frame and its scrollbar off', JSON.stringify(['251px', 'no']), JSON.stringify([fr.frame.style.height, fr.frame.attrs.scrolling]));
  eq('UI-BRD-35 then the page reports its own height', 300, fr.posted[3][0].height);
  const before = JSON.stringify([fr.frame.style, fr.posted.length]);
  for (const msg of [{ source: {}, data: { type: 'ui-board-height', height: 999 } }, { source: fr.frameWindow, data: { type: 'other', height: 999 } }, { source: fr.frameWindow, data: { type: 'ui-board-height', height: 'tall' } }, { source: fr.frameWindow, data: { type: 'ui-board-height', height: -5 } }, { source: fr.frameWindow, data: null }]) fr.listeners.message(msg);
  eq('UI-BRD-35 a message from another window, of another type or with no usable height changes nothing', before, JSON.stringify([fr.frame.style, fr.posted.length]));

  // UI-BRD-35: the page script of the board sizes a frame from its own window's report only
  const pageScript = /<script>\n([\s\S]*?)\n<\/script>/.exec(readRaw(web.out, 'index.html'))[1];
  const bf = { contentWindow: {}, style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const handlers = {};
  const stub = { querySelector: () => null, querySelectorAll: (sel) => (sel === 'main iframe' ? [bf] : []) };
  vm.runInNewContext(pageScript, { window: { addEventListener: (t, f) => { handlers[t] = f; }, pageXOffset: 0, pageYOffset: 0, scrollTo() {}, sessionStorage: null }, document: stub });
  handlers.message({ source: {}, data: { type: 'ui-board-height', height: 500 } });
  eq('UI-BRD-35 the page of the board ignores a report from a window that is not inside the frame', JSON.stringify({}), JSON.stringify(bf.style));
  handlers.message({ source: bf.contentWindow, data: { type: 'ui-board-height', height: 500.5 } });
  eq('UI-BRD-35 it sizes the frame from the report of the window inside it, scrollbar off', JSON.stringify(['501px', 'no']), JSON.stringify([bf.style.height, bf.attrs.scrolling]));
  handlers.message({ source: bf.contentWindow, data: { type: 'ui-board-height', height: 1e9 } });
  eq('UI-BRD-35 an absurd height is ignored', '501px', bf.style.height);

  // UI-BRD-37: the three shipped preview templates import the reporter of the layer, with the imports they already had
  for (const [layer, id] of [['ui-web', 'UI-WEB-16'], ['angular', 'UI-ANG-39'], ['ui-react-native', 'UI-RN-17']]) {
    const text = readText(path.join(REPO, 'stack', layer, 'templates', 'storybook-preview.ts'));
    check(`UI-BRD-37 ${id} the preview template of ${layer} imports the reporter once, from the copy of the layer`, text.split("import '../.claude/stack/ui/tooling/ui-board-reporter.js';").length === 2);
    check(`UI-BRD-37 ${id} the preview template of ${layer} keeps its determinism and pseudo-locale imports`, text.includes("import '../.claude/stack/ui/tooling/ui-determinism.js';") && text.includes("import '../.claude/stack/ui/tooling/ui-pseudo-locale.js';"));
  }
}

// UI-BRD-36: the config that cannot be read is exit 2 naming the file (the cases are in the UI-BRD-33 block above)

// the width switch of a page: [{platform, width, pressed, label}] in the order of the page
const widthsOf = (html) => [...html.matchAll(/<button type="button" data-width-button data-platform="(\w+)" data-width="(\d+)" aria-pressed="(true|false)">([^<]*)<\/button>/g)]
  .map((m) => ({ platform: m[1], width: Number(m[2]), pressed: m[3] === 'true', label: decode(m[4]) }));
// the panels of the states of a page: [{hidden, platform, html}]
const panelsOf = (html) => [...html.matchAll(/<div data-state-panel((?: data-platform="\w+")?)( hidden)?>\n([\s\S]*?)\n<\/div>(?=\n<div data-state-panel|\n<\/section>)/g)]
  .map((m) => ({ platform: m[1].replace(/ data-platform="(\w+)"/, '$1'), hidden: m[2] !== undefined, html: m[3] }));
const frameStyles = (html) => [...html.matchAll(/<iframe data-src="[^"]*" title="[^"]*"(?: style="([^"]*)")?><\/iframe>/g)].map((m) => m[1] || null);

// UI-BRD-7, UI-BRD-13: one entity per page, its states as a switcher at the top in the passport order, the first selected and alone shown
{
  const wide = entityPage(web.out, P.wide);
  eq('UI-BRD-7 the switcher has one button per resolved state, in the passport order', JSON.stringify(['default', 'error', 'wide']), JSON.stringify(statesOf(wide)));
  eq('UI-BRD-7 the first state is the selected one when the page opens', JSON.stringify(['true', 'false', 'false']), JSON.stringify([...wide.matchAll(/data-state-button aria-pressed="(true|false)"/g)].map((m) => m[1])));
  const panels = panelsOf(wide);
  eq('UI-BRD-7 one panel per state, and only the first is shown', JSON.stringify([false, true, true]), JSON.stringify(panels.map((p) => p.hidden)));
  eq('UI-BRD-7 a state is previewed once: each panel holds one frame', JSON.stringify([1, 1, 1]), JSON.stringify(panels.map((p) => frames(p.html).length)));
  check('UI-BRD-7 the switcher stands above the panels, below the facts of the entity', wide.indexOf('<dl>') < wide.indexOf('<button type="button" data-state-button') && wide.indexOf('<button type="button" data-state-button') < wide.indexOf('<div data-state-panel'));
  check('UI-BRD-7 the buttons switch in place: no link, no anchor target, no form', !/<form|<a [^>]*data-state-button|href="#/.test(wide));
  check('UI-BRD-7 a state with a frame has no height set by the page, so the page script can size it', frameStyles(wide).every((s) => s === null));
  const toggle = entityPage(web.out, P.toggle);
  eq('UI-BRD-7 an entity with one state has a switcher of one button and that panel is shown', JSON.stringify([['default'], [false]]), JSON.stringify([statesOf(toggle), panelsOf(toggle).map((p) => p.hidden)]));
  eq('UI-BRD-7 a base element and a block have no width switch and frames of the width of the page', JSON.stringify([[], [], [null, null, null]]), JSON.stringify([widthsOf(toggle), widthsOf(wide), frameStyles(wide)]));
  check('UI-BRD-7 UI-BRD-9 their panels carry no platform', panelsOf(wide).every((p) => p.platform === ''));

  // UI-BRD-13: the selected state of a screen is previewed in its layout, the other panels hold the other states
  const home = entityPage(web.out, P.home);
  eq('UI-BRD-13 the states of a screen are the buttons of its switcher', JSON.stringify(['default', 'empty']), JSON.stringify(statesOf(home)));
  eq('UI-BRD-13 each panel of a screen is one frame onto the composed page of its state, the first shown', JSON.stringify([[false, `${P.home} default in ${P.main}`], [true, `${P.home} empty in ${P.main}`]]),
    JSON.stringify(panelsOf(home).map((p) => [p.hidden, frames(p.html).map((f) => f[1]).join()])));
  eq('UI-BRD-13 the page of a layout has the switcher of the layout states and each panel previews that state alone', JSON.stringify([['default', 'compact'], [`${P.main} default`, `${P.main} compact`]]),
    JSON.stringify([statesOf(entityPage(web.out, P.main)), panelsOf(entityPage(web.out, P.main)).map((p) => frames(p.html)[0][1])]));
  eq('UI-BRD-7 the switcher of a screen with a missing layout still has its states', JSON.stringify(['default']), JSON.stringify(statesOf(entityPage(web.out, P.lost))));

  // UI-BRD-33: the width switch of a screen or a layout, at the defaults of the layers
  const sw = widthsOf(home);
  eq('UI-BRD-33 the width switch has the width of the web layer and that of the React Native layer, at their defaults', JSON.stringify([
    { platform: 'web', width: 1280, pressed: true, label: 'web 1280' }, { platform: 'rn', width: 390, pressed: false, label: 'react-native 390' }]), JSON.stringify(sw));
  check('UI-BRD-33 the width switch stands next to the state switcher, above the panels', home.indexOf('<button type="button" data-state-button') < home.indexOf('<button type="button" data-width-button') && home.indexOf('<button type="button" data-width-button') < home.indexOf('<div data-state-panel'));
  eq('UI-BRD-33 a web state opens at the web width: the platform of the panel and the width of its frame', JSON.stringify([['web', 'web'], ['width:1280px', 'width:1280px']]), JSON.stringify([panelsOf(home).map((p) => p.platform), panelsOf(home).map((p) => frameStyles(p.html)[0])]));
  eq('UI-BRD-33 the page of a layout has the width switch too, and opens at the web width', JSON.stringify([2, 'web', ['width:1280px', 'width:1280px']]),
    JSON.stringify([widthsOf(entityPage(web.out, P.main)).length, widthsOf(entityPage(web.out, P.main)).find((w) => w.pressed).platform, panelsOf(entityPage(web.out, P.main)).map((p) => frameStyles(p.html)[0])]));
  check('UI-BRD-33 the width of a screen with no layout is the web width as well, on its single frame', frameStyles(entityPage(web.out, P.lost)).join() === 'width:1280px');
  check('UI-BRD-33 no width is written into the composed page, whose frame keeps the width of its slot', !readRaw(web.out, 'composed', ...P.home.split('/'), 'default.html').includes('1280'));

  // UI-BRD-33: both config files are read, each with the default of its layer when the file or the key is absent
  const cfg = built('web', [], (root) => {
    put(root, '.claude/ui-web.json', { viewport: '1024x768', style: 'design/style' });
    put(root, '.claude/ui-react-native.json', { viewport: '360x800' });
  });
  eq('UI-BRD-33 the viewport key of each config gives the width of its choice', JSON.stringify([['web', 1024], ['rn', 360]]), JSON.stringify(widthsOf(entityPage(cfg.out, P.home)).map((w) => [w.platform, w.width])));
  eq('UI-BRD-33 the frame of a web state opens at the width of the web config', JSON.stringify(['width:1024px', 'width:1024px']), JSON.stringify(panelsOf(entityPage(cfg.out, P.home)).map((p) => frameStyles(p.html)[0])));
  const noKey = built('web', [], (root) => { put(root, '.claude/ui-web.json', { style: 'design/style' }); put(root, '.claude/ui-react-native.json', {}); });
  eq('UI-BRD-33 a config with no viewport key gives the default of its layer', JSON.stringify([['web', 1280], ['rn', 390]]), JSON.stringify(widthsOf(entityPage(noKey.out, P.home)).map((w) => [w.platform, w.width])));
  const onlyRn = built('web', [], (root) => put(root, '.claude/ui-react-native.json', { viewport: '430x932' }));
  eq('UI-BRD-33 one config file alone: the other layer keeps its default', JSON.stringify([['web', 1280], ['rn', 430]]), JSON.stringify(widthsOf(entityPage(onlyRn.out, P.home)).map((w) => [w.platform, w.width])));
  check('UI-BRD-33 the config is read for the widths only: no other key changes the page', JSON.stringify(entityPage(noKey.out, P.home)) === JSON.stringify(entityPage(web.out, P.home)));
  for (const [what, file, text] of [['an unreadable web config', '.claude/ui-web.json', '{ nope'], ['a web config that is no object', '.claude/ui-web.json', '[]'], ['a viewport of the wrong shape', '.claude/ui-react-native.json', '{"viewport":"390"}'], ['a viewport that is no string', '.claude/ui-react-native.json', '{"viewport":390}']]) {
    const bad = built('web', [], (root) => put(root, file, text));
    eq(`UI-BRD-36 UI-BRD-3 ${what} is exit 2`, 2, bad.r.status);
    check(`UI-BRD-36 UI-BRD-3 ${what}: one message naming the file, and nothing is written`, bad.r.stdout === '' && bad.r.stderr.startsWith(`ui-board: ${file}`) && !fs.existsSync(bad.out), bad.r.stderr);
  }

  // UI-BRD-11: an entity with a problem has no switcher and no panel
  const broken = built('web', [], (root) => put(root, 'src/ui/base/controls/broken/design/broken.json', '{ "level": '));
  const brokenPage = entityPage(broken.out, 'src/ui/base/controls/broken');
  check('UI-BRD-11 UI-BRD-7 the page of an entity with a problem has no switcher, no width switch and no panel', !/data-state-button|data-width-button|data-state-panel/.test(brokenPage.slice(brokenPage.indexOf('<main>'), brokenPage.indexOf('</main>'))));
}

// UI-BRD-6, UI-BRD-32: the tree is a column of its own that stays in view and scrolls by itself; the page script keeps its offset
{
  const html = readRaw(web.out, 'index.html');
  const css = /<style>\n([\s\S]*?)\n<\/style>/.exec(html)[1];
  const navRule = /(?:^|\n)nav\{([^}]*)\}/.exec(css)[1];
  check('UI-BRD-6 the tree is sticky at the top of the window, as high as the window, and scrolls by itself', /position:sticky/.test(navRule) && /top:0/.test(navRule) && /height:100vh/.test(navRule) && /overflow:auto/.test(navRule), navRule);
  check('UI-BRD-6 the tree is a column on the left of the entity: the nav comes before the main element in a row', /body\{[^}]*display:flex/.test(css) && html.indexOf('<nav>') < html.indexOf('<main>'));
  const script = /<script>\n([\s\S]*?)\n<\/script>/.exec(html)[1];
  check('UI-BRD-32 the page script keeps the scroll offset of the tree in the browser between pages and puts it back', /sessionStorage\.getItem/.test(script) && /sessionStorage\.setItem/.test(script) && /scrollTop = Number\(kept\)/.test(script) && /addEventListener\('scroll'/.test(script));
  check('UI-BRD-32 a page with no kept offset leaves the tree at the top: no scrolling into view', !/scrollIntoView/.test(script));
  check('UI-BRD-32 UI-BRD-7 the page script never navigates and never writes a location, so a state switch does not move the page', !/location\.(?:assign|replace)|location\.(?:href|hash)\s*=[^=]|\.hash\s*=|window\.open/.test(script));
}

// UI-BRD-77 to UI-BRD-84: the width switch of every page, its widths from the key `boardWidths` of the platform config
{
  const switchOf = (html) => [...html.matchAll(/<button type="button" data-board-width="(\d*)" aria-pressed="(true|false)">([^<]*)<\/button>/g)].map((m) => [m[1], m[2] === 'true', m[3]]);
  const SWITCH_SCRIPT = /<script>\n(\(function \(\) \{\n  var buttons = [\s\S]*?)\n<\/script>/;
  const keyed = (list, extra) => built('web', [], (root) => put(root, '.claude/ui-web.json', Object.assign({ boardWidths: list }, extra || {})));
  const wb = keyed([390, 1280]);
  for (const [what, key] of [['a base element', 'button'], ['a base element with one state', 'toggle'], ['a block', 'field'], ['a block of the features', 'summary']]) {
    const html = entityPage(wb.out, P[key]);
    eq(`UI-BRD-78 UI-BRD-79 UI-BRD-77 ${what} has "page width" and the listed widths in the order of the list, and opens on page width`, JSON.stringify([['', true, 'page width'], ['390', false, '390'], ['1280', false, '1280']]), JSON.stringify(switchOf(html)));
    eq(`UI-BRD-79 UI-BRD-80 ${what}: the frames open with no width of their own, which is today's rendering`, true, frameStyles(html).every((s) => s === null));
    check(`UI-BRD-78 ${what} has no switch of the two fixed widths`, !html.includes('<button type="button" data-width-button'));
  }
  const wHome = entityPage(wb.out, P.home);
  eq('UI-BRD-78 UI-BRD-79 a screen has the listed widths and opens at its viewport width, which is listed here', JSON.stringify([['390', false, '390'], ['1280', true, '1280']]), JSON.stringify(switchOf(wHome)));
  check('UI-BRD-78 a screen no longer offers the width of the other platform', !/<button type="button" data-width-button|react-native/.test(wHome));
  eq('UI-BRD-79 UI-BRD-80 a screen opens at its viewport width, in every panel', JSON.stringify(['width:1280px', 'width:1280px']), JSON.stringify(panelsOf(wHome).map((p) => frameStyles(p.html)[0])));
  check('UI-BRD-78 the panels of a screen carry no platform, so the page script of the two-width switch has nothing to apply', panelsOf(wHome).every((p) => p.platform === ''));
  eq('UI-BRD-78 a layout has the same switch', JSON.stringify([['390', false, '390'], ['1280', true, '1280']]), JSON.stringify(switchOf(entityPage(wb.out, P.main))));
  const wv = keyed([390, 768], { viewport: '1024x768' });
  eq('UI-BRD-79 an opening width that is not listed is offered first, pressed', JSON.stringify([['1024', true, '1024'], ['390', false, '390'], ['768', false, '768']]), JSON.stringify(switchOf(entityPage(wv.out, P.home))));
  eq('UI-BRD-79 UI-BRD-80 the frames of that screen open at the viewport width', JSON.stringify(['width:1024px', 'width:1024px']), JSON.stringify(panelsOf(entityPage(wv.out, P.home)).map((p) => frameStyles(p.html)[0])));
  eq('UI-BRD-79 a base element of that board has page width and the listed widths only', JSON.stringify(['', '390', '768']), JSON.stringify(switchOf(entityPage(wv.out, P.button)).map((c) => c[0])));
  eq('UI-BRD-77 the order of the list is the order of the choices', JSON.stringify(['', '1280', '390']), JSON.stringify(switchOf(entityPage(keyed([1280, 390]).out, P.button)).map((c) => c[0])));

  // UI-BRD-80: the script of the switch, run against stand-in elements, sets the width of every frame of the panels and gives "page width" the opening width back
  const frameRun = (html, clicks) => {
    const script = SWITCH_SCRIPT.exec(html)[1];
    const buttons = [...html.matchAll(/data-board-width="(\d*)"/g)].map((m) => ({ v: m[1], pressed: null, handler: null, getAttribute() { return this.v; }, setAttribute(k, v) { this.pressed = v; }, addEventListener(e, h) { this.handler = h; } }));
    const els = frameStyles(html).map((s) => ({ style: { width: s === null ? '' : s.replace(/^width:/, '') } }));
    new Function('document', script)({ querySelectorAll: (sel) => (sel === '[data-board-width]' ? buttons : els) });
    return clicks.map((c) => { buttons.find((b) => b.v === c).handler(); return [els.map((f) => f.style.width).join(), buttons.filter((b) => b.pressed === 'true').map((b) => b.v).join()]; });
  };
  eq('UI-BRD-80 a click sets the width of every frame of the page and presses its choice', JSON.stringify([['390px,390px', '390'], ['1280px,1280px', '1280'], ['390px,390px', '390']]), JSON.stringify(frameRun(wHome, ['390', '1280', '390'])));
  eq('UI-BRD-79 UI-BRD-80 page width gives the frames of a base element back no width', JSON.stringify([['390px,390px', '390'], [',', '']]), JSON.stringify(frameRun(entityPage(wb.out, P.button), ['390', ''])));
  eq('UI-BRD-80 the width of a screen chosen back to its opening width is that width', JSON.stringify([['390px,390px', '390'], ['1280px,1280px', '1280']]), JSON.stringify(frameRun(wHome, ['390', '1280'])));

  // UI-BRD-81, UI-BRD-84: the width is state of the script; it is the same text on every page of the key, names no width and touches the frame only
  const script = SWITCH_SCRIPT.exec(wHome)[1];
  check('UI-BRD-81 the script of the switch is the same on every page of the key and names no width', script === SWITCH_SCRIPT.exec(entityPage(wb.out, P.button))[1] && !/\d{3}/.test(script));
  check('UI-BRD-81 the script of the switch is on the pages of the key only', SWITCH_SCRIPT.test(wHome) && !SWITCH_SCRIPT.test(entityPage(web.out, P.home)) && !entityPage(web.out, P.home).includes('data-board-width='));
  check('UI-BRD-84 UI-BRD-80 the script sets the width of the frame and reaches nothing inside it', !/contentWindow|contentDocument|postMessage/.test(script));
  eq('UI-BRD-81 UI-BRD-16 two builds of the same tree with the same key are byte-identical', JSON.stringify(snap(wb.out)), JSON.stringify(snap(keyed([390, 1280]).out)));

  // UI-BRD-82: without the key, or with it in the file of the other platform only, the board is built as before
  const wr = built('web', [], (root) => put(root, '.claude/ui-react-native.json', { boardWidths: [320, 640] }));
  eq('UI-BRD-77 UI-BRD-82 the key of the other platform changes no byte of a web board', JSON.stringify(snap(built('web').out)), JSON.stringify(snap(wr.out)));
  eq('UI-BRD-82 without the key a screen has the switch of two widths and a base element has none', JSON.stringify([2, 0]), JSON.stringify([widthsOf(entityPage(web.out, P.home)).length, switchOf(entityPage(web.out, P.button)).length]));

  // UI-BRD-82, UI-BRD-81: the width script follows the key, never the text: author text that holds the attribute name changes nothing
  const prose = built('web', [], (root) => {
    const f = path.join(root, ...`${P.button}/design/button.json`.split('/'));
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    doc.states[0].name = 'x data-board-width= y';
    fs.writeFileSync(f, JSON.stringify(doc));
  });
  const proseButton = entityPage(prose.out, P.button);
  eq('UI-BRD-82 UI-BRD-81 a page of a platform with no key whose text holds " data-board-width=" has the page script only', JSON.stringify([true, 1]), JSON.stringify([proseButton.includes(' data-board-width='), (proseButton.match(/<script>/g) || []).length]));

  // UI-BRD-77, UI-BRD-36: a key of the wrong shape is exit 2 naming the file and the key, and nothing is written
  for (const [what, file, doc] of [
    ['a boardWidths that is no list', '.claude/ui-web.json', { boardWidths: '390' }], ['an empty boardWidths', '.claude/ui-web.json', { boardWidths: [] }],
    ['a boardWidths with a duplicate', '.claude/ui-web.json', { boardWidths: [390, 390] }], ['a boardWidths with a zero', '.claude/ui-react-native.json', { boardWidths: [0, 390] }],
    ['a boardWidths with a negative number', '.claude/ui-react-native.json', { boardWidths: [-1] }], ['a boardWidths with a fraction', '.claude/ui-web.json', { boardWidths: [390.5] }],
    ['a boardWidths with a string item', '.claude/ui-web.json', { boardWidths: ['390'] }], ['a boardWidths that is null', '.claude/ui-web.json', { boardWidths: null }],
  ]) {
    const bad = built('web', [], (root) => put(root, file, doc));
    eq(`UI-BRD-77 UI-BRD-36 ${what} is exit 2`, 2, bad.r.status);
    check(`UI-BRD-77 UI-BRD-36 ${what}: one message naming the file and the key, and nothing is written`, bad.r.stdout === '' && bad.r.stderr.startsWith(`ui-board: ${file}: key "boardWidths"`) && !fs.existsSync(bad.out), bad.r.stderr);
  }

  // UI-BRD-83: the board is the only reader of the key, so no screenshot, baseline or accessibility result can depend on it
  const tooling = path.join(REPO, 'stack', 'ui', 'tooling');
  const readers = fs.readdirSync(tooling).filter((f) => /\.(?:cjs|js)$/.test(f) && f !== 'ui-board.cjs' && readText(path.join(tooling, f)).includes('boardWidths'));
  eq('UI-BRD-83 no script of the layer but the board reads boardWidths', JSON.stringify([]), JSON.stringify(readers));
}

// UI-BRD-16: determinism
{
  const a = built('web');
  const b = built('web');
  eq('UI-BRD-16 two builds of the same tree in two directories are byte-identical, the marker included', JSON.stringify(snap(a.out)), JSON.stringify(snap(b.out)));
  eq('UI-BRD-16 a build over its own earlier output is byte-identical too', JSON.stringify(snap(a.out)), (() => { board(a.root, 'build'); return JSON.stringify(snap(a.out)); })());
  const crlfFree = Object.keys(snap(a.out)).filter((f) => f.endsWith('.html') && !f.startsWith('files/')).every((f) => !readRaw(a.out, f).includes('\r'));
  check('UI-BRD-16 the pages and the composed pages use LF line ends', crlfFree);
}

// ---------------------------------------------------------------------------------------------------------------------------
// the React Native board
// ---------------------------------------------------------------------------------------------------------------------------
const SAMPLES_FILE = '.ui-rn-samples/samples.stories.tsx';
const COMPOSED_FILE = '.ui-board-samples/composed.stories.tsx';
const PLAIN_FILE = '.ui-board-samples/samples.stories.tsx';
// a stand-in for the built Storybook: the index.json and a few files, a story for each sample and for the composed screens
function storybook(root, dir, skip) {
  const entries = {};
  let n = 0;
  for (const e of Object.values(fx.ENT)) {
    for (const s of e.states) {
      const rel = fx.samplePath('rn', e, s);
      // the samples of a screen and of a layout are plain stories of .ui-board-samples, the others stories of .ui-rn-samples
      const plain = e.level === 'screen' || e.level === 'layout';
      if (rel !== skip) entries[`s${n++}`] = { id: `${plain ? 'ui-board-plain' : 'ui-rn-samples'}--sample${n}`, type: 'story', name: rel, importPath: `./${plain ? PLAIN_FILE : SAMPLES_FILE}` };
    }
  }
  for (const [k, s] of [['home', 'default'], ['home', 'empty'], ['settings', 'default']]) {
    entries[`c${n++}`] = { id: `ui-board-samples--story${n}`, type: 'story', name: `${P[k]}#${s}`, importPath: `./${COMPOSED_FILE}` };
  }
  put(root, `${dir}/index.json`, { v: 5, entries });
  put(root, `${dir}/iframe.html`, '<!doctype html><title>storybook</title>\n');
  put(root, `${dir}/assets/app.js`, Buffer.from([0, 1, 2, 255]));
  return entries;
}
const idOf = (entries, name) => Object.values(entries).find((e) => e.name === name).id;

{
  const root = tmp('ui-board-rn');
  fx.build(root, 'rn');
  const entries = storybook(root, 'sb');

  // UI-BRD-12: refusals before anything is written
  const none = board(root, 'build');
  eq('UI-BRD-12 UI-BRD-3 a React Native state with no --storybook is exit 2', 2, none.status);
  check('UI-BRD-12 the message names the sample, nothing is written', none.stderr.includes(`${P.main}/design/samples/default.sample.tsx`) && none.stdout === '' && !fs.existsSync(path.join(root, 'ui-board')), none.stderr);
  const gap = tmp('ui-board-rn-gap');
  fx.build(gap, 'rn');
  storybook(gap, 'sb', fx.samplePath('rn', fx.ENT.toggle, 'default'));
  const missing = board(gap, 'build', '--storybook', 'sb');
  eq('UI-BRD-12 a build with no story of a sample is exit 2', 2, missing.status);
  check('UI-BRD-12 the message names that sample and nothing is written', missing.stderr.includes(fx.samplePath('rn', fx.ENT.toggle, 'default')) && !fs.existsSync(path.join(gap, 'ui-board')), missing.stderr);
  const noindex = tmp('ui-board-rn-noindex');
  fx.build(noindex, 'rn');
  put(noindex, 'sb/iframe.html', 'x');
  eq('UI-BRD-12 a --storybook directory with no index.json is exit 2', 2, board(noindex, 'build', '--storybook', 'sb').status);
  const nested = tmp('ui-board-rn-nested');
  fx.build(nested, 'rn');
  storybook(nested, 'ui-board/storybook');
  eq('UI-BRD-12 a --storybook directory inside --out is exit 2', 2, board(nested, 'build', '--storybook', 'ui-board/storybook').status);

  const ok = board(root, 'build', '--storybook', 'sb');
  eq('UI-BRD-12 a React Native board with the Storybook build exits 0', 0, ok.status);
  eq('UI-BRD-3 the last line', 'ui-board: wrote 10 entities\n', ok.stdout);
  const out = path.join(root, 'ui-board');
  const button = entityPage(out, P.button);
  const from = `entities/${P.button}.html`;
  eq('UI-BRD-12 a state is a frame onto the story of its sample in the copy of the Storybook, found by the name of the sample', JSON.stringify([
    [`${relUrl(from, 'storybook/iframe.html')}?id=${idOf(entries, fx.samplePath('rn', fx.ENT.button, 'default'))}&viewMode=story`, `${P.button} default`],
    [`${relUrl(from, 'storybook/iframe.html')}?id=${idOf(entries, fx.samplePath('rn', fx.ENT.button, 'disabled'))}&viewMode=story`, `${P.button} disabled`],
  ]), JSON.stringify(frames(button)));
  check('UI-BRD-12 the Storybook build is copied below storybook/ byte for byte', ['index.json', 'iframe.html', 'assets/app.js'].every((f) => hash(fs.readFileSync(path.join(out, 'storybook', ...f.split('/')))) === hash(fs.readFileSync(path.join(root, 'sb', ...f.split('/'))))));
  check('UI-BRD-12 the page loads no resource over the network', !/(?:src|href)="(?:[a-z]+:)?\/\//i.test(button) && !/<script[^>]*\ssrc=/i.test(button));

  // UI-BRD-5, UI-BRD-7, UI-BRD-33: the page shell is the one of the web board; a React Native state opens at the React Native width
  const rnHome = entityPage(out, P.home);
  eq('UI-BRD-7 a React Native screen has the switcher of its states, the first shown alone', JSON.stringify([['default', 'empty'], [false, true]]), JSON.stringify([statesOf(rnHome), panelsOf(rnHome).map((p) => p.hidden)]));
  eq('UI-BRD-33 a React Native state opens at the React Native width: the choice that is pressed, the platform of the panels and the width of the frames', JSON.stringify([
    [{ platform: 'web', width: 1280, pressed: false, label: 'web 1280' }, { platform: 'rn', width: 390, pressed: true, label: 'react-native 390' }], ['rn', 'rn'], ['width:390px', 'width:390px']]),
  JSON.stringify([widthsOf(rnHome), panelsOf(rnHome).map((p) => p.platform), panelsOf(rnHome).map((p) => frameStyles(p.html)[0])]));
  eq('UI-BRD-7 UI-BRD-33 a React Native base element has the switcher and no width switch, its frames take the width of the page', JSON.stringify([['default', 'disabled'], [], [null, null]]),
    JSON.stringify([statesOf(button), widthsOf(button), panelsOf(button).map((p) => frameStyles(p.html)[0])]));
  eq('UI-BRD-5 UI-BRD-16 the page script of the React Native board is the one of the web board', /<script>\n([\s\S]*?)\n<\/script>/.exec(button)[1], /<script>\n([\s\S]*?)\n<\/script>/.exec(entityPage(web.out, P.button))[1]);
  const rnCfg = tmp('ui-board-rn-config');
  fs.cpSync(root, rnCfg, { recursive: true });
  fs.rmSync(path.join(rnCfg, 'ui-board'), { recursive: true });
  put(rnCfg, '.claude/ui-react-native.json', { viewport: '430x932' });
  put(rnCfg, '.claude/ui-web.json', { viewport: '1100x700' });
  eq('UI-BRD-33 the React Native board reads both configs', 0, board(rnCfg, 'build', '--storybook', 'sb').status);
  const cfgHome = entityPage(path.join(rnCfg, 'ui-board'), P.home);
  eq('UI-BRD-33 the choices carry the widths of the configs and the frames open at the React Native one', JSON.stringify([[1100, 430], ['width:430px', 'width:430px']]), JSON.stringify([widthsOf(cfgHome).map((w) => w.width), panelsOf(cfgHome).map((p) => frameStyles(p.html)[0])]));
  // UI-BRD-77 to UI-BRD-79: boardWidths of the React Native file, in points; the key of the web file changes nothing here
  put(rnCfg, '.claude/ui-react-native.json', { boardWidths: [360, 430] });
  put(rnCfg, '.claude/ui-web.json', { boardWidths: [640] });
  eq('UI-BRD-77 the React Native board with boardWidths builds', 0, board(rnCfg, 'build', '--storybook', 'sb').status);
  const bwOut = path.join(rnCfg, 'ui-board');
  const bwSwitch = (html) => [...html.matchAll(/<button type="button" data-board-width="(\d*)" aria-pressed="(true|false)">([^<]*)<\/button>/g)].map((m) => [m[1], m[2] === 'true']);
  eq('UI-BRD-78 UI-BRD-79 a React Native base element has page width and the listed widths, and opens on page width', JSON.stringify([['', true], ['360', false], ['430', false]]), JSON.stringify(bwSwitch(entityPage(bwOut, P.button))));
  eq('UI-BRD-78 UI-BRD-79 a React Native screen has the listed widths and its viewport width, 390 by default, offered first and pressed', JSON.stringify([['390', true], ['360', false], ['430', false]]), JSON.stringify(bwSwitch(entityPage(bwOut, P.home))));
  eq('UI-BRD-79 UI-BRD-80 the frames of that screen open at 390', JSON.stringify(['width:390px', 'width:390px']), JSON.stringify(panelsOf(entityPage(bwOut, P.home)).map((p) => frameStyles(p.html)[0])));

  // UI-BRD-13, UI-BRD-15: the composed story of a screen in its layout
  const homeFrom = `entities/${P.home}.html`;
  eq('UI-BRD-13 UI-BRD-15 a screen in a layout is the composed story named <screen path>#<state>', JSON.stringify([
    [`${relUrl(homeFrom, 'storybook/iframe.html')}?id=${idOf(entries, `${P.home}#default`)}&viewMode=story`, `${P.home} default in ${P.main}`],
    [`${relUrl(homeFrom, 'storybook/iframe.html')}?id=${idOf(entries, `${P.home}#empty`)}&viewMode=story`, `${P.home} empty in ${P.main}`],
  ]), JSON.stringify(frames(entityPage(out, P.home))));
  const lost = entityPage(out, P.lost);
  check('UI-BRD-13 a React Native screen whose layout is missing is previewed alone with the line no layout', lost.includes('<p class="note">no layout</p>') && frames(lost).length === 1);
  eq('UI-BRD-12 UI-BRD-15 the sample of a screen is a frame onto its plain story', `${relUrl(`entities/${P.lost}.html`, 'storybook/iframe.html')}?id=${idOf(entries, fx.samplePath('rn', fx.ENT.lost, 'default'))}&viewMode=story`, frames(lost)[0][0]);
  eq('UI-BRD-12 UI-BRD-15 the states of a layout are frames onto the plain stories of its samples', JSON.stringify(['default', 'compact'].map((s) => `${relUrl(`entities/${P.main}.html`, 'storybook/iframe.html')}?id=${idOf(entries, fx.samplePath('rn', fx.ENT.main, s))}&viewMode=story`)), JSON.stringify(frames(entityPage(out, P.main)).map((x) => x[0])));
  // a plain story of a screen or a layout sample missing from the build is exit 2 naming the sample
  for (const [what, key, state] of [['a screen', 'lost', 'default'], ['a layout', 'main', 'compact']]) {
    const gapRoot = tmp('ui-board-rn-plain-gap');
    fx.build(gapRoot, 'rn');
    storybook(gapRoot, 'sb', fx.samplePath('rn', fx.ENT[key], state));
    const g = board(gapRoot, 'build', '--storybook', 'sb');
    eq(`UI-BRD-12 UI-BRD-3 a build with no plain story of the sample of ${what} is exit 2`, 2, g.status);
    check(`UI-BRD-12 the message names the sample of ${what} and nothing is written`, g.stderr.includes(fx.samplePath('rn', fx.ENT[key], state)) && g.stdout === '' && !fs.existsSync(path.join(gapRoot, 'ui-board')), g.stderr);
  }
  // the kinds of the two samples differ: a React Native screen in a layout whose first sample is a web one
  const kinds = tmp('ui-board-rn-kinds');
  fx.build(kinds, 'rn');
  storybook(kinds, 'sb');
  put(kinds, `${P.main}/design/samples/default.html`, '<p>layout</p>\n');
  const mainJson = path.join(kinds, ...`${P.main}/design/main.json`.split('/'));
  const mainDoc = JSON.parse(fs.readFileSync(mainJson, 'utf8'));
  mainDoc.states[0].sample = `${P.main}/design/samples/default.html`;
  fs.writeFileSync(mainJson, JSON.stringify(mainDoc));
  eq('UI-BRD-13 a screen and a layout of different kinds build', 0, boardStub(kinds, {}, 'build', '--storybook', 'sb').status);
  const kindsHome = entityPage(path.join(kinds, 'ui-board'), P.home);
  check('UI-BRD-13 the screen state is previewed alone with the line no layout when the kinds differ', (kindsHome.match(/<p class="note">no layout<\/p>/g) || []).length === 2 && frames(kindsHome).length === 2 && !kindsHome.includes('composed'));
  check('UI-BRD-14 no composed page is written for a React Native screen', !fs.existsSync(path.join(out, 'composed')));
  const noComposed = tmp('ui-board-rn-nocomposed');
  fx.build(noComposed, 'rn');
  const all = storybook(noComposed, 'sb');
  const idx = JSON.parse(readRaw(noComposed, 'sb/index.json'));
  for (const k of Object.keys(idx.entries)) if (idx.entries[k].name === `${P.home}#empty`) delete idx.entries[k];
  put(noComposed, 'sb/index.json', idx);
  const nc = board(noComposed, 'build', '--storybook', 'sb');
  eq('UI-BRD-15 a build with no composed story of a screen in a layout is exit 2', 2, nc.status);
  check('UI-BRD-15 the message names the story and the stories file, and nothing is written', nc.stderr.includes(`${P.home}#empty`) && nc.stderr.includes('.ui-board-samples') && !fs.existsSync(path.join(noComposed, 'ui-board')) && all !== null, nc.stderr);

  // UI-BRD-9: a root may hold both kinds
  const mixed = tmp('ui-board-mixed');
  fx.build(mixed, 'rn');
  storybook(mixed, 'sb');
  put(mixed, `${P.icon}/design/samples/default.html`, '<p>web sample</p>\n');
  const f = path.join(mixed, ...`${P.icon}/design/icon.json`.split('/'));
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.states[0].sample = `${P.icon}/design/samples/default.html`;
  fs.writeFileSync(f, JSON.stringify(doc));
  eq('UI-BRD-9 a root that holds web and React Native samples builds', 0, boardStub(mixed, {}, 'build', '--storybook', 'sb').status);
  const icon = entityPage(path.join(mixed, 'ui-board'), P.icon);
  eq('UI-BRD-9 the web sample is a frame onto the copied file, the React Native sample onto its story', JSON.stringify([relUrl(`entities/${P.icon}.html`, `files/${P.icon}/design/samples/default.html`)]), JSON.stringify(frames(icon).map((x) => x[0])));
  // UI-BRD-79, UI-BRD-80: a screen whose first state is web and whose later state is React Native, with boardWidths of the web file: the
  // page platform is the web one, so every frame opens at the web viewport width, the width of the pressed choice, never at the 390 of the other platform
  const mixedScreen = tmp('ui-board-mixed-screen');
  fx.build(mixedScreen, 'rn');
  storybook(mixedScreen, 'sb');
  put(mixedScreen, `${P.home}/design/samples/default.html`, '<p>web sample</p>\n');
  const hf = path.join(mixedScreen, ...`${P.home}/design/home.json`.split('/'));
  const hdoc = JSON.parse(fs.readFileSync(hf, 'utf8'));
  hdoc.states[0].sample = `${P.home}/design/samples/default.html`;
  fs.writeFileSync(hf, JSON.stringify(hdoc));
  put(mixedScreen, '.claude/ui-web.json', { boardWidths: [320, 1280] });
  const ms = boardStub(mixedScreen, {}, 'build', '--storybook', 'sb');
  eq('UI-BRD-79 a screen of web and React Native states with boardWidths builds', 0, ms.status);
  const msHome = entityPage(path.join(mixedScreen, 'ui-board'), P.home);
  const pressed = [...msHome.matchAll(/data-board-width="(\d*)" aria-pressed="true"/g)].map((m) => `width:${m[1]}px`);
  eq('UI-BRD-79 UI-BRD-80 every panel of the screen opens at the width of the pressed choice, the web viewport width', JSON.stringify([['width:1280px'], ['width:1280px', 'width:1280px']]), JSON.stringify([pressed, panelsOf(msHome).map((p) => frameStyles(p.html)[0])]));
  const noSb = tmp('ui-board-web-only');
  fx.build(noSb, 'web');
  eq('UI-BRD-9 a web-only root needs no --storybook', 0, board(noSb, 'build').status);

  // UI-BRD-15: the stories command
  const st = board(root, 'stories');
  eq('UI-BRD-15 stories exits 0', 0, st.status);
  eq('UI-BRD-15 stories ends with its count of every story written: 3 composed and 6 plain', 'ui-board: wrote 9 stories\n', st.stdout);
  const l = `${P.main}/design/samples/default.sample`;
  const h1 = `${P.home}/design/samples/default.sample`;
  const h2 = `${P.home}/design/samples/empty.sample`;
  const s1 = `${P.settings}/design/samples/default.sample`;
  eq('UI-BRD-15 the file renders the screen sample as the children of the first state of its layout, named <screen path>#<state>', [
    '// Generated by ui-board.cjs stories from the passports. Do not edit or commit: the board job writes it before the Storybook build.',
    "import React from 'react';",
    `import Sample0 from ${JSON.stringify(`../${l}`)};`,
    `import Sample1 from ${JSON.stringify(`../${h1}`)};`,
    `import Sample2 from ${JSON.stringify(`../${h2}`)};`,
    `import Sample3 from ${JSON.stringify(`../${s1}`)};`,
    '',
    "export default { title: 'ui-board-samples' };",
    '',
    `export const story0 = { name: ${JSON.stringify(`${P.home}#default`)}, render: () => <Sample0><Sample1 /></Sample0> };`,
    `export const story1 = { name: ${JSON.stringify(`${P.home}#empty`)}, render: () => <Sample0><Sample2 /></Sample0> };`,
    `export const story2 = { name: ${JSON.stringify(`${P.settings}#default`)}, render: () => <Sample0><Sample3 /></Sample0> };`,
    '',
  ].join('\n'), readRaw(root, COMPOSED_FILE));
  const again = readRaw(root, COMPOSED_FILE);
  board(root, 'stories');
  eq('UI-BRD-15 UI-BRD-16 the story file is the same on a second run', again, readRaw(root, COMPOSED_FILE));
  const plainRels = [`${P.main}/design/samples/compact.sample`, `${P.main}/design/samples/default.sample`, `${P.home}/design/samples/default.sample`, `${P.home}/design/samples/empty.sample`, `${P.lost}/design/samples/default.sample`, `${P.settings}/design/samples/default.sample`];
  eq('UI-BRD-12 UI-BRD-15 a plain story per React Native sample of a screen and of a layout, named by the repository path of the sample', [
    '// Generated by ui-board.cjs stories from the passports. Do not edit or commit: the board job writes it before the Storybook build.',
    "import React from 'react';",
    ...plainRels.map((r, i) => `import Sample${i} from ${JSON.stringify(`../${r}`)};`),
    '',
    "export default { title: 'ui-board-plain-samples' };",
    '',
    ...plainRels.map((r, i) => `export const plain${i} = { name: ${JSON.stringify(`${r}.tsx`)}, render: () => <Sample${i} /> };`),
    '',
  ].join('\n'), readRaw(root, PLAIN_FILE));
  check('UI-BRD-15 the plain stories hold no sample of a base element or a block', !readRaw(root, PLAIN_FILE).includes('src/ui/') && !readRaw(root, PLAIN_FILE).includes('/blocks/'));
  const webStories = board(noSb, 'stories');
  eq('UI-BRD-15 a root with no React Native screen or layout sample writes no story', 'ui-board: wrote 0 stories\n', webStories.stdout);
  check('UI-BRD-15 both files then have the default export and no story', ![COMPOSED_FILE, PLAIN_FILE].some((f) => /export const /.test(readRaw(noSb, f))) && readRaw(noSb, COMPOSED_FILE).includes("export default { title: 'ui-board-samples' };") && readRaw(noSb, PLAIN_FILE).includes("export default { title: 'ui-board-plain-samples' };"));
  for (const [what, args] of [['--out', ['--out', 'x']], ['--storybook', ['--storybook', 'sb']], ['an unknown option', ['--bogus']]]) {
    const r = board(root, 'stories', ...args);
    eq(`UI-BRD-15 UI-BRD-3 stories with ${what} is exit 2`, 2, r.status);
    check(`UI-BRD-15 stories with ${what}: one message on standard error`, r.stdout === '' && /^ui-board: .+\n$/.test(r.stderr), r.stderr);
  }
  eq('UI-BRD-15 stories refuses a --root that is not a directory', 2, run(SCRIPT, ['--root', path.join(root, 'nowhere'), 'stories']).status);

  // UI-BRD-16 for the React Native board
  const second = board(root, 'build', '--storybook', 'sb');
  eq('UI-BRD-16 a second React Native build', 0, second.status);
  const copy = tmp('ui-board-rn-copy');
  fs.cpSync(root, copy, { recursive: true });
  fs.rmSync(path.join(copy, 'ui-board'), { recursive: true });
  board(copy, 'build', '--storybook', 'sb');
  eq('UI-BRD-16 the React Native board is byte-identical in another directory, the copied Storybook included', JSON.stringify(snap(out)), JSON.stringify(snap(path.join(copy, 'ui-board'))));
}

// ---------------------------------------------------------------------------------------------------------------------------
// the web board with a Storybook: a state is rendered from its story (UI-BRD-24 to UI-BRD-28, UI-BRD-34)
// ---------------------------------------------------------------------------------------------------------------------------
// A stand-in for the built Storybook of a web project: the index.json with the given story entries (in the order given, which is not the
// byte order of the ids on purpose) and the files a copy must keep byte for byte.
function webStorybook(root, dir, ids, extra) {
  const entries = {};
  ids.forEach((id, i) => { entries[`e${i}`] = { id, type: 'story', name: id, importPath: `./${id}.stories.ts` }; });
  for (const [k, v] of Object.entries(extra || {})) entries[k] = v;
  put(root, `${dir}/index.json`, { v: 5, entries });
  put(root, `${dir}/iframe.html`, '<!doctype html><title>storybook</title>\n');
  put(root, `${dir}/assets/app.js`, Buffer.from([0, 1, 2, 255]));
}
const storyUrl = (from, id) => `${relUrl(from, 'storybook/iframe.html')}?id=${id}&viewMode=story`;
const MARK = '<p class="note">mockup, no component yet</p>';

{
  // The stories of the table below, by id. Listed in the index in reverse byte order: the first by id must win, not the first listed.
  const STORIES = {
    'a-dup--disabled': { ds: 'DS-BUTTON', state: 'disabled' },
    'button--default': { ds: 'DS-BUTTON', state: 'default' },
    'button--disabled': { ds: 'DS-BUTTON', state: 'disabled' },
    'field--default': { ds: 'DS-FIELD', state: 'default' },
    'wide--default': { ds: 'DS-FIELD-WIDE', state: 'default' },
    'wide--wide': { ds: 'DS-FIELD-WIDE', state: 'wide' },
    'icon--no-state': { ds: 'DS-ICON' },
    'only--state': { state: 'default' },
    'both--element': { ds: 'DS-TOGGLE', screen: fx.ENT.settings.dir, state: 'default' },
    'home--default': { screen: fx.ENT.home.dir, state: 'default' },
    'home--no-state': { screen: fx.ENT.home.dir },
    'layout--compact': { screen: fx.ENT.main.dir, state: 'compact' },
    'plain--story': {},
  };
  const IDS = Object.keys(STORIES);
  const index = [...IDS].reverse();
  const setup = (edit, ids) => {
    const root = tmp('ui-board-web-sb');
    fx.build(root, 'web');
    webStorybook(root, 'sb', ids || index, { d0: { id: 'zz--docs', type: 'docs', name: 'Docs', importPath: './zz.mdx' } });
    if (edit) edit(root);
    return root;
  };
  const run1 = (root, extraTable, ...more) => {
    const log = path.join(tmp('ui-board-web-log'), 'opened.txt');
    const settleLog = path.join(tmp('ui-board-web-settle'), 'settled.txt');
    const r = boardStub(root, Object.assign({ stories: STORIES, log, settleLog }, extraTable), 'build', '--storybook', 'sb', ...more);
    return { r, log, opened: fs.existsSync(log) ? lines(readRaw(log)) : null, settled: fs.existsSync(settleLog) ? lines(readRaw(settleLog)).length : 0 };
  };

  const root = setup();
  const { r, opened, settled } = run1(root);
  const out = path.join(root, 'ui-board');
  eq('UI-BRD-48 UI-BRD-24 UI-BRD-34 the lookup of the stories settles no page: nothing is captured, so no wait for fonts, images or a quiet DOM', 0, settled);
  eq('UI-BRD-24 a build with a Storybook of stories exits 0', 0, r.status);
  eq('UI-BRD-3 the last line is the same as without a Storybook', 'ui-board: wrote 10 entities\n', r.stdout);
  eq('UI-BRD-24 UI-BRD-34 the board opens every story entry of the build once, in byte order of the id, and no docs entry', JSON.stringify([...IDS].sort()), JSON.stringify(opened));

  // an element state with a story is the story, the sample is the second view (UI-BRD-10, UI-BRD-26)
  const buttonFrom = `entities/${P.button}.html`;
  const button = entityPage(out, P.button);
  eq('UI-BRD-10 UI-BRD-26 each state of an element is the frame onto its story, then the frame onto its sample', JSON.stringify([
    [storyUrl(buttonFrom, 'button--default'), `${P.button} default`],
    [relUrl(buttonFrom, `files/${fx.samplePath('web', fx.ENT.button, 'default')}`), `${P.button} default sample`],
    [storyUrl(buttonFrom, 'a-dup--disabled'), `${P.button} disabled`],
    [relUrl(buttonFrom, `files/${fx.samplePath('web', fx.ENT.button, 'disabled')}`), `${P.button} disabled sample`],
  ]), JSON.stringify(frames(button)));
  check('UI-BRD-25 a state with a story has no mockup line', !button.includes(MARK));
  eq('UI-BRD-26 the sample view of each state of a story is headed sample', 2, (button.match(/<h4>sample<\/h4>/g) || []).length);
  eq('UI-BRD-26 the page still holds one block per state', JSON.stringify(['default', 'disabled']), JSON.stringify(statesOf(button)));
  check('UI-BRD-26 the sample is not rewritten: the copy is the source followed by the reporter of UI-BRD-35 and nothing else changed', readRaw(out, 'files', ...fx.samplePath('web', fx.ENT.button, 'default').split('/')).startsWith(readRaw(root, fx.samplePath('web', fx.ENT.button, 'default'))));

  // a state with no story: its sample under the line, and no second view (UI-BRD-25)
  const iconFrom = `entities/${P.icon}.html`;
  const icon = entityPage(out, P.icon);
  eq('UI-BRD-24 a story with ds and no state is no state story: the state shows its sample under the mockup line, in the frame of a sample', JSON.stringify([[relUrl(iconFrom, `files/${fx.samplePath('web', fx.ENT.icon, 'default')}`), `${P.icon} default`]]), JSON.stringify(frames(icon)));
  check('UI-BRD-25 the line mockup, no component yet stands above the frame', icon.indexOf(MARK) !== -1 && icon.indexOf(MARK) < icon.indexOf('<iframe') && (icon.match(/mockup, no component yet/g) || []).length === 1);
  check('UI-BRD-25 a state with no story has no sample heading', !icon.includes('<h4>sample</h4>'));
  check('UI-BRD-25 the line is on the page and not in the copied sample', !readRaw(out, 'files', ...fx.samplePath('web', fx.ENT.icon, 'default').split('/')).includes('mockup, no component yet'));

  // a derived element keeps the story of the entity its sample comes from (UI-BRD-7, UI-BRD-24)
  const wideFrom = `entities/${P.wide}.html`;
  const wide = entityPage(out, P.wide);
  eq('UI-BRD-24 a state inherited through extends is found by the id of the entity that declares it, an own state by its own id', JSON.stringify([
    [storyUrl(wideFrom, 'field--default'), `${P.wide} default`],
    [relUrl(wideFrom, `files/${fx.samplePath('web', fx.ENT.field, 'default')}`), `${P.wide} default sample`],
    [relUrl(wideFrom, `files/${fx.samplePath('web', fx.ENT.field, 'error')}`), `${P.wide} error`],
    [storyUrl(wideFrom, 'wide--wide'), `${P.wide} wide`],
    [relUrl(wideFrom, `files/${fx.samplePath('web', fx.ENT.wide, 'wide')}`), `${P.wide} wide sample`],
  ]), JSON.stringify(frames(wide)));
  eq('UI-BRD-25 only the inherited state with no story under the id of its owner has the line', 1, (wide.match(/mockup, no component yet/g) || []).length);

  // a screen is keyed by its path with `screen`; a story with `ds` too is an element story (UI-BRD-24, UI-BRD-28)
  const homeFrom = `entities/${P.home}.html`;
  const home = entityPage(out, P.home);
  eq('UI-BRD-28 UI-BRD-29 UI-BRD-103 a screen state with a story (the screen parameter naming its path) is that story, its sample view is the sample composed in its layout; one with no story is the composed sample under the line', JSON.stringify([
    [storyUrl(homeFrom, 'home--default'), `${P.home} default`],
    [relUrl(homeFrom, `composed/${P.home}/default.html`), `${P.home} default sample in ${P.main}`],
    [relUrl(homeFrom, `composed/${P.home}/empty.html`), `${P.home} empty in ${P.main}`],
  ]), JSON.stringify(frames(home)));
  eq('UI-BRD-33 UI-BRD-35 the story frame of a screen and its sample view open at the width of the web platform, in a panel of that platform; a state with no story has the same', JSON.stringify(['width:1280px', 'width:1280px', 'width:1280px']), JSON.stringify(frameStyles(home)));
  check('UI-BRD-7 UI-BRD-24 the states of a screen with a story are panels of the switcher, the story frame first in its panel', statesOf(home).join() === 'default,empty' && panelsOf(home).length === 2 && panelsOf(home)[0].html.indexOf('home--default') < panelsOf(home)[0].html.indexOf('<h4>sample</h4>'), JSON.stringify(panelsOf(home).map((p) => p.platform)));
  check('UI-BRD-25 UI-BRD-28 the screen state with no story has the line above its composed frame, the one with a story none', (home.match(/mockup, no component yet/g) || []).length === 1 && home.indexOf(MARK) > home.indexOf('home--default') && home.indexOf(MARK) < home.indexOf(`composed/${P.home}/empty.html`.replace(/\//g, '/')));
  check('UI-BRD-14 the composed pages are still written for the sample views', fs.existsSync(path.join(out, 'composed', ...P.home.split('/'), 'default.html')) && fs.existsSync(path.join(out, 'composed', ...P.home.split('/'), 'empty.html')));
  const settings = entityPage(out, P.settings);
  check('UI-BRD-24 UI-BRD-103 a story with both ds and screen is the element story of its ds and is ignored as the story of the screen', !frames(settings).some((f) => f[0].includes('both--element')) && settings.includes(MARK));
  eq('UI-BRD-24 the element story of both ds and screen is the story of the element DS-TOGGLE', storyUrl(`entities/${P.toggle}.html`, 'both--element'), frames(entityPage(out, P.toggle))[0][0]);
  const lost = entityPage(out, P.lost);
  check('UI-BRD-25 a screen whose layout is missing and that has no story shows the line and the no layout note', lost.includes(MARK) && lost.includes('<p class="note">no layout</p>'));

  // a layout state has a story keyed by the layout path (UI-BRD-28)
  const mainFrom = `entities/${P.main}.html`;
  eq('UI-BRD-28 a layout state with a story is that story and its sample; the state with none is its sample under the line', JSON.stringify([
    [relUrl(mainFrom, `files/${fx.samplePath('web', fx.ENT.main, 'default')}`), `${P.main} default`],
    [storyUrl(mainFrom, 'layout--compact'), `${P.main} compact`],
    [relUrl(mainFrom, `files/${fx.samplePath('web', fx.ENT.main, 'compact')}`), `${P.main} compact sample`],
  ]), JSON.stringify(frames(entityPage(out, P.main))));

  // UI-BRD-27: the Storybook is copied below storybook/ and the board is the same for the same input (UI-BRD-16)
  check('UI-BRD-27 the Storybook build is copied below storybook/ byte for byte', ['index.json', 'iframe.html', 'assets/app.js'].every((f) => hash(fs.readFileSync(path.join(out, 'storybook', ...f.split('/')))) === hash(fs.readFileSync(path.join(root, 'sb', ...f.split('/'))))));
  check('UI-BRD-85 the page of a state with a story carries the one inline page script and loads nothing over the network', (button.match(/<script/gi) || []).length === 1 && !/<script[^>]*src=/i.test(button) && !/(?:src|href)="(?:[a-z]+:)?\/\//i.test(button));
  const again = setup();
  run1(again);
  eq('UI-BRD-16 the same tree and the same Storybook give the same board, byte for byte, with the story frames', JSON.stringify(snap(out)), JSON.stringify(snap(path.join(again, 'ui-board'))));
  const reordered = setup(null, IDS);
  run1(reordered);
  const pagesOf = (dir) => Object.fromEntries(Object.entries(snap(dir)).filter(([k]) => k !== 'storybook/index.json'));
  eq('UI-BRD-16 UI-BRD-24 the order of the index does not change the pages of the board', JSON.stringify(pagesOf(out)), JSON.stringify(pagesOf(path.join(reordered, 'ui-board'))));

  // a story with a state whose sample is not copied: the story still shows, the sample view says missing (UI-BRD-11)
  const gap = setup((rt) => {
    put(rt, `${P.toggle}/outside.html`, '<p>outside</p>\n');
    const f = path.join(rt, ...`${P.toggle}/design/toggle.json`.split('/'));
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    doc.states[0].sample = `${P.toggle}/outside.html`;
    fs.writeFileSync(f, JSON.stringify(doc));
    // and a screen with no story whose sample is not copied: no preview at all and no line
    put(rt, `${P.lost}/outside.html`, '<p>outside</p>\n');
    const g = path.join(rt, ...`${P.lost}/design/lost.json`.split('/'));
    const d2 = JSON.parse(fs.readFileSync(g, 'utf8'));
    d2.states[0].sample = `${P.lost}/outside.html`;
    fs.writeFileSync(g, JSON.stringify(d2));
  });
  const gr = run1(gap);
  eq('UI-BRD-11 a build with a sample that is not copied exits 0', 0, gr.r.status);
  const gToggle = entityPage(path.join(gap, 'ui-board'), P.toggle);
  eq('UI-BRD-11 UI-BRD-24 a web state with a story and no copied sample still shows its story, and sample missing in the place of the sample view', JSON.stringify([[storyUrl(`entities/${P.toggle}.html`, 'both--element'), `${P.toggle} default`]]), JSON.stringify(frames(gToggle)));
  check('UI-BRD-11 the sample view says sample missing with the pointer', gToggle.includes(`<h4>sample</h4>\n<p class="note">sample missing</p>\n<p>${P.toggle}/outside.html</p>`) && !gToggle.includes(MARK));
  const gLost = entityPage(path.join(gap, 'ui-board'), P.lost);
  check('UI-BRD-11 UI-BRD-25 a web state with no story and no copied sample has no frame and no mockup line', frames(gLost).length === 0 && !gLost.includes(MARK) && gLost.includes('sample missing'));

  // UI-BRD-34: the browser starts only with --storybook and a web state
  const none = tmp('ui-board-web-nosb');
  fx.build(none, 'web');
  const nl = path.join(tmp('ui-board-web-nolog'), 'opened.txt');
  const nr = boardStub(none, { launchFail: true, log: nl }, 'build');
  eq('UI-BRD-34 a board with no --storybook starts no browser: a browser that cannot start is no error', 0, nr.status);
  check('UI-BRD-25 UI-BRD-27 a run with no --storybook shows every web state as its sample under the line', (entityPage(path.join(none, 'ui-board'), P.button).match(/mockup, no component yet/g) || []).length === 2 && !fs.existsSync(nl));
  const rnRoot = tmp('ui-board-rn-nobrowser');
  fx.build(rnRoot, 'rn');
  storybook(rnRoot, 'sb');
  const rnr = boardStub(rnRoot, { launchFail: true, log: nl }, 'build', '--storybook', 'sb');
  eq('UI-BRD-34 a root with no web state starts no browser even with --storybook', 0, rnr.status);
  check('UI-BRD-34 and opens no story', !fs.existsSync(nl));

  // UI-BRD-34, UI-BRD-27: exit 2, one message, nothing written
  const fails = [
    ['a browser that cannot start', { launchFail: true }, /browser cannot start/],
    ['a story that failed to render', { stories: Object.assign({}, STORIES, { 'field--default': { error: true } }) }, /story field--default failed to render/],
    ['a story that shows neither its content nor an error', { stories: Object.assign({}, STORIES, { 'icon--no-state': { hang: true } }) }, /story icon--no-state shows neither its content nor an error/],
    ['a story with the render marker and no content in its story container (UI-BRD-48)', { stories: Object.assign({}, STORIES, { 'icon--no-state': { empty: true } }) }, /story icon--no-state shows neither its content nor an error/],
    ['a story whose page the browser loses', { stories: Object.assign({}, STORIES, { 'plain--story': { crash: true } }) }, /story plain--story cannot be shown/],
    ['a story whose parameters cannot be read', { stories: Object.assign({}, STORIES, { 'home--no-state': { evaluateFail: true } }) }, /story home--no-state cannot be read/],
  ];
  for (const [what, table, msg] of fails) {
    const f = setup();
    const fr = run1(f, table);
    eq(`UI-BRD-34 ${what} is exit 2`, 2, fr.r.status);
    check(`UI-BRD-34 ${what}: one message on standard error naming the cause, none on standard output`, fr.r.stdout === '' && /^ui-board: .+\n$/.test(fr.r.stderr) && msg.test(fr.r.stderr), fr.r.stderr);
    check(`UI-BRD-34 ${what}: nothing is written`, !fs.existsSync(path.join(f, 'ui-board')));
  }
  const noindex = tmp('ui-board-web-noindex');
  fx.build(noindex, 'web');
  put(noindex, 'sb/iframe.html', 'x');
  const ni = run1(noindex);
  eq('UI-BRD-27 a web build whose --storybook has no readable index.json is exit 2', 2, ni.r.status);
  check('UI-BRD-27 UI-BRD-34 the message names the index and no browser was needed', /index\.json/.test(ni.r.stderr) && ni.opened === null && !fs.existsSync(path.join(noindex, 'ui-board')), ni.r.stderr);

  // UI-LAY-8 to UI-LAY-11, UI-BRD-60 to UI-BRD-62: the lookup runs up to UI_RENDER_WORKERS pages and the board is the same for every count.
  // The stories are given delays that fall with the byte order of their ids, so with more than one page the last stories finish first, and
  // the first story of a state by id (`a-dup--disabled`, the slowest) is the one that completes last.
  const slow = (extra) => Object.fromEntries([...IDS].sort().map((id, i) => [id, Object.assign({}, STORIES[id], { delay: 90 - i * 6 }, (extra || {})[id])]));
  const byCount = (n, table, edit) => {
    const root = setup(edit);
    const pagesLog = path.join(tmp('ui-board-web-pages'), 'pages.txt');
    const openLog = path.join(tmp('ui-board-web-open'), 'opened.txt');
    const r = boardStubEnv(root, Object.assign({ stories: slow(), log: openLog, pagesLog }, table), n === null ? { UI_RENDER_WORKERS: '' } : { UI_RENDER_WORKERS: String(n) }, 'build', '--storybook', 'sb');
    const pages = fs.existsSync(pagesLog) ? lines(readRaw(pagesLog)) : null;
    const opened = fs.existsSync(openLog) ? lines(readRaw(openLog)) : [];
    return { root, r, pages, opened, tree: fs.existsSync(path.join(root, 'ui-board')) ? snap(path.join(root, 'ui-board')) : null };
  };
  const one = byCount(1, {});
  eq('UI-LAY-8 UI-BRD-60 a build with UI_RENDER_WORKERS=1 exits 0', 0, one.r.status);
  eq('UI-LAY-8 UI-LAY-10 the value 1 is the serial lookup: one page, one story open at a time', JSON.stringify(['pages 1 live 1']), JSON.stringify(one.pages));
  const four = byCount(4, {});
  eq('UI-BRD-60 a build with UI_RENDER_WORKERS=4 exits 0', 0, four.r.status);
  eq('UI-BRD-60 UI-LAY-10 the lookup with 4 has four pages of the one browser and at most four stories open at once', JSON.stringify(['pages 4 live 4']), JSON.stringify(four.pages));
  eq('UI-BRD-61 UI-LAY-9 UI-BRD-47 the board is the same, byte for byte, for 1 and 4 pages, with the stories finishing in the opposite order', JSON.stringify(one.tree), JSON.stringify(four.tree));
  eq('UI-BRD-61 UI-LAY-9 the lines on standard output and on standard error are the same for 1 and 4', JSON.stringify([one.r.stdout, one.r.stderr]), JSON.stringify([four.r.stdout, four.r.stderr]));
  const two = byCount(2, {});
  eq('UI-LAY-10 the lookup with 2 has two pages and at most two stories open at once', JSON.stringify(['pages 2 live 2']), JSON.stringify(two.pages));
  const eight = byCount(8, {});
  eq('UI-LAY-8 the ceiling 8 is legal and a build with it has the same board', JSON.stringify(one.tree), JSON.stringify(eight.tree));
  const dflt = byCount(null, {});
  eq('UI-LAY-8 an unset or empty UI_RENDER_WORKERS is 4', JSON.stringify(['pages 4 live 4']), JSON.stringify(dflt.pages));
  eq('UI-BRD-60 UI-BRD-24 the first story by id wins for a state whatever order the stories finished in: the slowest story of byte order first is the story of its state', true, frames(entityPage(path.join(four.root, 'ui-board'), P.button)).some((f) => f[0] === storyUrl(`entities/${P.button}.html`, 'a-dup--disabled')));
  for (const bad of ['0', '9', '-1', '1.5', 'four', '4 ', ' 4', '0x4', '1e1']) {
    const b = byCount(bad, {});
    eq(`UI-LAY-11 UI-BRD-60 UI_RENDER_WORKERS=${JSON.stringify(bad)} is exit 2`, 2, b.r.status);
    check(`UI-LAY-11 UI_RENDER_WORKERS=${JSON.stringify(bad)}: one message on standard error names the variable and the value, none on standard output`, b.r.stdout === '' && b.r.stderr === `ui-board: UI_RENDER_WORKERS ${JSON.stringify(bad)} is not a whole number from 1 to 8\n`, b.r.stderr);
    check(`UI-LAY-11 UI_RENDER_WORKERS=${JSON.stringify(bad)}: no browser started and nothing written`, b.pages === null && b.tree === null && !fs.existsSync(path.join(b.root, 'ui-board')));
  }
  // The variable is read by a build that opens stories only (UI-LAY-11, UI-BRD-62): no --storybook, and a root with no web state, never read it.
  const noSb = boardStubEnv(none, { launchFail: true }, { UI_RENDER_WORKERS: 'many' }, 'build');
  eq('UI-LAY-11 a board with no --storybook opens no browser and does not read UI_RENDER_WORKERS', 0, noSb.status);
  const rnBad = boardStubEnv(rnRoot, { launchFail: true }, { UI_RENDER_WORKERS: 'many' }, 'build', '--storybook', 'sb');
  eq('UI-BRD-62 a React Native root needs no browser lookup: the worker count has nothing to do there', 0, rnBad.status);
  // A failed lookup names the first failing story in byte order of the ids, the one the serial lookup names, though a later story fails first.
  const failing = { 'field--default': { error: true, delay: 80 }, 'home--no-state': { evaluateFail: true, delay: 1 } };
  const failTable = (n) => byCount(n, { stories: slow(failing) });
  const f1 = failTable(1);
  const f4 = failTable(4);
  eq('UI-BRD-62 UI-LAY-10 a failed lookup with one page is exit 2 naming the first failing story', 2, f1.r.status);
  check('UI-BRD-62 UI-LAY-10 the story named is the first failing one in byte order of the ids', /story field--default failed to render/.test(f1.r.stderr), f1.r.stderr);
  eq('UI-BRD-62 UI-LAY-9 the exit code and the message of a failed lookup are the same with 4 pages, though home--no-state failed first', JSON.stringify([f1.r.status, f1.r.stdout, f1.r.stderr]), JSON.stringify([f4.r.status, f4.r.stdout, f4.r.stderr]));
  check('UI-BRD-62 a failed lookup writes nothing', f4.tree === null);
  eq('UI-BRD-62 UI-LAY-10 with one page the serial lookup stops at the first failure: the five stories up to field--default are opened and no other', JSON.stringify([...IDS].sort().slice(0, 5)), JSON.stringify(f1.opened));
  check('UI-BRD-62 UI-LAY-10 with 4 pages no new story is started after a failure: the stories in flight finish and the rest are not opened', f4.opened.length >= 5 && f4.opened.length < IDS.length, JSON.stringify(f4.opened));
}

finish('the board of the web and of the React Native fixture has the tree, the states, built from and used in, the screens in their layouts, the states of web entities rendered from the stories of a Storybook with the sample as a second view and as the fallback under the mockup line, the refusals and byte-identical output');
