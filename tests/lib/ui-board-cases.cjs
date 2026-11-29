// tests/lib/ui-board-cases.cjs — the cases of tests/ui-board.test.sh (facts UI-BRD-1 to UI-BRD-3, UI-BRD-5 to UI-BRD-16): the board
// generator stack/ui/tooling/ui-board.cjs is RUN on a fixture project (tests/lib/ui-board-fixture.cjs) of ten entities in neutral names, for
// the web and for React Native. The web board needs no browser: a state is a frame onto the copied sample. A React Native state is a
// frame onto a story of a Storybook build, which the cases stand in for with a directory that holds the index.json of such a build.
// Node core only. The CI jobs of the board are tests/ui-board-ci.test.sh.

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-board-fixture.cjs');

const REPO = path.join(__dirname, '..', '..');
const SCRIPT = path.join(REPO, 'stack', 'ui', 'tooling', 'ui-board.cjs');
const P = Object.fromEntries(Object.entries(fx.ENT).map(([k, e]) => [k, e.dir]));

// Run in the root itself, so that a page that names the directory of the run names the fixture.
const board = (root, ...args) => run(SCRIPT, ['--root', root, ...args], { cwd: root });
const lines = (text) => text.split('\n').filter((l) => l !== '');
const readText = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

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
const entityPage = (out, p) => readText(out, 'entities', ...`${p}.html`.split('/'));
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
const h3s = (html) => [...html.matchAll(/<h3>([^<]*)<\/h3>/g)].map((m) => decode(m[1]));
const frames = (html) => [...html.matchAll(/<iframe src="([^"]*)" title="([^"]*)"/g)].map((m) => [decode(m[1]), decode(m[2])]);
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

// UI-BRD-1, UI-BRD-3: one command, one last line, the board is a tree of static files that opens from file://
{
  eq('UI-BRD-1 UI-BRD-3 build exits 0', 0, web.r.status);
  eq('UI-BRD-3 the last line and the only line of a clean build', 'ui-board: wrote 10 entities\n', web.r.stdout);
  eq('UI-BRD-1 nothing on standard error', '', web.r.stderr);
  check('UI-BRD-1 the default output directory is ui-board below the root', fs.existsSync(path.join(web.out, 'index.html')));
  const everything = snap(web.out);
  const html = Object.keys(everything).filter((f) => f.endsWith('.html') && !f.startsWith('files/'));
  check('UI-BRD-1 the pages hold no script element', html.every((f) => !/<script/i.test(readText(web.out, f))), html.join());
  check('UI-BRD-1 the pages load nothing over the network and use no absolute link',
    html.every((f) => !/(?:src|href)="(?:[a-z]+:)?\/\//i.test(readText(web.out, f))));
  check('UI-BRD-1 UI-BRD-16 a page names no absolute path of the machine', html.every((f) => !readText(web.out, f).includes(web.root)));
  check('UI-BRD-16 a page names neither the repository nor the temporary directory', html.every((f) => !readText(web.out, f).includes(REPO) && !readText(web.out, f).includes(os.tmpdir())));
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
  check('UI-BRD-2 the refusal writes nothing into it', JSON.stringify(Object.keys(snap(foreign))) === JSON.stringify(['keep.txt']) && readText(foreign, 'keep.txt') === 'mine');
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
  const index = readText(web.out, 'index.html');
  check('UI-BRD-5 the index holds the tree and the count of each level',
    JSON.stringify(treeOf(index)) === JSON.stringify(treeOf(entityPage(web.out, P.home))) && ['base: 3', 'block: 3', 'screen: 3', 'layout: 1'].every((c) => index.includes(`<li>${c}</li>`)));
  const wanted = ['<a href="'];
  check('UI-BRD-5 every page holds the whole tree: a link to every page of an entity', ['index.html', ...ALL_PAGES.map((p) => `entities/${p}.html`)].every((rel) => {
    const html = readText(web.out, rel);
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
  check('UI-BRD-5 every copied file is a byte copy at its repository path', copied.length > 0 && copied.every((rel) => again[`files/${rel}`] === hash(source(rel))));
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
  eq('UI-BRD-6 base by group, blocks by group or feature, screens by layout with the layout first, byte order below each', JSON.stringify(expected), JSON.stringify(treeOf(readText(web.out, 'index.html'))));
  const page = entityPage(web.out, P.settings);
  check('UI-BRD-6 each leaf links to the page of the entity and the open page is marked', page.includes('<a href="settings.html" aria-current="page">settings</a>') && page.includes('<a href="../../../app/layouts/main.html">main</a>'));
  // byte order, not locale order: an uppercase name sorts before a lowercase one
  const r = built('web', [], (root) => {
    fs.cpSync(path.join(root, ...P.icon.split('/')), path.join(root, 'src', 'ui', 'base', 'controls', 'Zed'), { recursive: true });
    fs.renameSync(path.join(root, 'src', 'ui', 'base', 'controls', 'Zed', 'design', 'icon.json'), path.join(root, 'src', 'ui', 'base', 'controls', 'Zed', 'design', 'Zed.json'));
    const doc = JSON.parse(readText(root, 'src/ui/base/controls/Zed/design/Zed.json'));
    doc.id = 'DS-ZED';
    doc.states = doc.states.map((s) => ({ name: s.name, sample: s.sample }));
    put(root, 'src/ui/base/controls/Zed/design/Zed.json', JSON.stringify(doc));
  });
  eq('UI-BRD-6 names are sorted in byte order (Zed before button)', JSON.stringify(['controls', '    Zed', '    button', '    icon']), JSON.stringify(treeOf(readText(r.out, 'index.html')).slice(1, 5).map((l, i) => (i === 0 ? l.slice(2) : l))));
}

// UI-BRD-7, UI-BRD-10: all resolved states in the passport order, each previewed once as a frame onto the copied sample
{
  const wide = entityPage(web.out, P.wide);
  eq('UI-BRD-7 the states of an entity that extends another: the inherited ones first, then its own', JSON.stringify(['default', 'error', 'wide']), JSON.stringify(h3s(wide)));
  const from = `entities/${P.wide}.html`;
  eq('UI-BRD-7 UI-BRD-10 each state is one frame onto the copied sample of the entity it comes from',
    JSON.stringify([
      [relUrl(from, `files/${P.field}/design/samples/default.html`), `${P.wide} default`],
      [relUrl(from, `files/${P.field}/design/samples/error.html`), `${P.wide} error`],
      [relUrl(from, `files/${P.wide}/design/samples/wide.html`), `${P.wide} wide`],
    ]), JSON.stringify(frames(wide)));
  check('UI-BRD-7 the page states the level, the group and the id of a block', wide.includes('<dt>level</dt><dd>block</dd>') && wide.includes('<dt>group</dt><dd>forms</dd>') && wide.includes('<dt>id</dt><dd>DS-FIELD-WIDE</dd>'));
  check('UI-BRD-7 the page of a screen states its route', entityPage(web.out, P.home).includes('<dt>route</dt><dd>/home</dd>'));
  eq('UI-BRD-7 a passport order that is not alphabetical is kept (disabled follows default, both from the passport)', JSON.stringify(['default', 'disabled']), JSON.stringify(h3s(entityPage(web.out, P.button))));
  const sample = `${P.field}/design/samples/default.html`;
  eq('UI-BRD-10 the sample is shown as it is: the copy equals the source', readText(web.root, sample), readText(web.out, 'files', ...sample.split('/')));
  const reorder = built('web', [], (root) => {
    const f = path.join(root, ...`${P.button}/design/button.json`.split('/'));
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    doc.states.reverse();
    fs.writeFileSync(f, JSON.stringify(doc));
  });
  eq('UI-BRD-7 the order follows the passport, never the name', JSON.stringify(['disabled', 'default']), JSON.stringify(h3s(entityPage(reorder.out, P.button))));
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
  check('UI-BRD-11 its tree line is marked with the problem code', treeOf(readText(r.out, 'index.html')).includes('    broken [malformed]'));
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
  const composed = readText(web.out, 'composed', ...P.home.split('/'), 'default.html');
  const layoutDir = `${P.main}/design/samples`;
  const base = relUrl(`composed/${P.home}/default.html`, `files/${layoutDir}`);
  const layoutText = readText(web.root, `${layoutDir}/default.html`);
  const inner = `<iframe src="${relUrl(`${layoutDir}/x`, `${P.home}/design/samples/default.html`)}" title="${P.home} default" style="width:100%;height:360px;border:0"></iframe>`;
  eq('UI-BRD-14 the composed page is the layout sample with the content of the marked element replaced by a frame, and a base element',
    layoutText.replace('<head>', `<head><base href="${base}/">`).replace('<p>placeholder</p>', inner), composed);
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
  const nestedText = readText(nested.out, 'composed', ...P.home.split('/'), 'default.html');
  check('UI-BRD-14 the end tag of the marked element is the one that closes it: nested elements of the same name are replaced with it', nestedText.includes('<main data-ui-slot="content"><iframe ') && nestedText.includes('></iframe></main><footer>end</footer>') && !nestedText.includes('inner'), nestedText);
  eq('UI-BRD-14 a layout sample with one marker prints no slot line', 'ui-board: wrote 10 entities\n', web.r.stdout);
  const fragment = built('web', [], (root) => put(root, `${layoutDir}/default.html`, '<div data-ui-slot=\'content\'>x</div>\r\n<p>tail</p>\r\n'));
  const fragText = readText(fragment.out, 'composed', ...P.home.split('/'), 'default.html');
  check('UI-BRD-14 a fragment with no head gets one with the base element, a single-quoted marker counts, and the page has LF line ends', fragText.startsWith('<head><base href="') && fragText.includes('<div data-ui-slot=\'content\'><iframe ') && !fragText.includes('\r'), fragText);
}

// UI-BRD-6: an entry with no level of the four stands in a fourth branch
{
  const r = built('web', [], (root) => put(root, 'src/misc/thing/design/thing.json', '{ "level": "weird" }'));
  const tree = treeOf(readText(r.out, 'index.html'));
  eq('UI-BRD-6 an entry with no level stands in a fourth branch unplaced, after screens, marked with its problem code', JSON.stringify(['unplaced', '  thing [level-mismatch]']), JSON.stringify(tree.slice(-2)));
  eq('UI-BRD-6 the three branches stay in their order before it', JSON.stringify(['base', 'blocks', 'screens']), JSON.stringify(tree.filter((l) => /^[a-z]/.test(l)).slice(0, 3)));
  check('UI-BRD-6 a build without such an entry has no unplaced branch', !treeOf(readText(web.out, 'index.html')).includes('unplaced'));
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

// UI-BRD-16: determinism
{
  const a = built('web');
  const b = built('web');
  eq('UI-BRD-16 two builds of the same tree in two directories are byte-identical, the marker included', JSON.stringify(snap(a.out)), JSON.stringify(snap(b.out)));
  eq('UI-BRD-16 a build over its own earlier output is byte-identical too', JSON.stringify(snap(a.out)), (() => { board(a.root, 'build'); return JSON.stringify(snap(a.out)); })());
  const crlfFree = Object.keys(snap(a.out)).filter((f) => f.endsWith('.html') && !f.startsWith('files/')).every((f) => !readText(a.out, f).includes('\r'));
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
  check('UI-BRD-12 the page loads no resource over the network', !/(?:src|href)="(?:[a-z]+:)?\/\//i.test(button) && !/<script/i.test(button));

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
  eq('UI-BRD-13 a screen and a layout of different kinds build', 0, board(kinds, 'build', '--storybook', 'sb').status);
  const kindsHome = entityPage(path.join(kinds, 'ui-board'), P.home);
  check('UI-BRD-13 the screen state is previewed alone with the line no layout when the kinds differ', (kindsHome.match(/<p class="note">no layout<\/p>/g) || []).length === 2 && frames(kindsHome).length === 2 && !kindsHome.includes('composed'));
  check('UI-BRD-14 no composed page is written for a React Native screen', !fs.existsSync(path.join(out, 'composed')));
  const noComposed = tmp('ui-board-rn-nocomposed');
  fx.build(noComposed, 'rn');
  const all = storybook(noComposed, 'sb');
  const idx = JSON.parse(readText(noComposed, 'sb/index.json'));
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
  eq('UI-BRD-9 a root that holds web and React Native samples builds', 0, board(mixed, 'build', '--storybook', 'sb').status);
  const icon = entityPage(path.join(mixed, 'ui-board'), P.icon);
  eq('UI-BRD-9 the web sample is a frame onto the copied file, the React Native sample onto its story', JSON.stringify([relUrl(`entities/${P.icon}.html`, `files/${P.icon}/design/samples/default.html`)]), JSON.stringify(frames(icon).map((x) => x[0])));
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
  ].join('\n'), readText(root, COMPOSED_FILE));
  const again = readText(root, COMPOSED_FILE);
  board(root, 'stories');
  eq('UI-BRD-15 UI-BRD-16 the story file is the same on a second run', again, readText(root, COMPOSED_FILE));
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
  ].join('\n'), readText(root, PLAIN_FILE));
  check('UI-BRD-15 the plain stories hold no sample of a base element or a block', !readText(root, PLAIN_FILE).includes('src/ui/') && !readText(root, PLAIN_FILE).includes('/blocks/'));
  const webStories = board(noSb, 'stories');
  eq('UI-BRD-15 a root with no React Native screen or layout sample writes no story', 'ui-board: wrote 0 stories\n', webStories.stdout);
  check('UI-BRD-15 both files then have the default export and no story', ![COMPOSED_FILE, PLAIN_FILE].some((f) => /export const /.test(readText(noSb, f))) && readText(noSb, COMPOSED_FILE).includes("export default { title: 'ui-board-samples' };") && readText(noSb, PLAIN_FILE).includes("export default { title: 'ui-board-plain-samples' };"));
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

finish('the board of the web and of the React Native fixture has the tree, the states, built from and used in, the screens in their layouts, the refusals and byte-identical output');
