// tests/lib/ui-board-changes-cases.cjs — the cases of tests/ui-board-changes.test.sh (facts UI-BRD-2, UI-BRD-90 to UI-BRD-94, UI-BRD-96, UI-BRD-97, and UI-BRD-5, UI-BRD-16,
// UI-BRD-42 as they stand with the changes page): stack/ui/tooling/ui-board.cjs build --changes <ref> is RUN on the fixture of
// tests/lib/ui-board-changes-world.cjs, a real git repository whose branch changes one element, over a stand-in Storybook index (the browser of the story lookup is
// the stub of tests/lib/ui-board-browser-stub.cjs). Node core only, plus `git` on PATH. No browser: the frames are checked as the HTML that holds them; the page in
// a real browser is tests/ui-board-changes-browser.test.sh.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const w = require('./ui-board-changes-world.cjs');
const { stackDir } = require('./ui-layers.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const BOARD = path.join(stackDir(), 'ui', 'tooling', 'ui-board.cjs');
const STUB = path.join(__dirname, 'ui-board-browser-stub.cjs');
const TIME = '2026-12-02T10:20:30Z';
const P = w.P;
const SHA = '0123456789abcdef0123456789abcdef01234567';

// The stories of the stand-in Storybook: one per state of the five entities of a change to the icon, each naming its entity and state.
const STORIES = {
  'icon--default': { ds: 'DS-ICON', state: 'default' },
  'main--default': { screen: P.main, state: 'default' },
  'main--compact': { screen: P.main, state: 'compact' },
  'home--default': { screen: P.home, state: 'default' },
  'home--empty': { screen: P.home, state: 'empty' },
  'lost--default': { screen: P.lost, state: 'default' },
  'settings--default': { screen: P.settings, state: 'default' },
};
// What the before build holds: every story but two, so that the layout state `compact` and the screen `lost` are new in the merge request.
const BEFORE_IDS = Object.keys(STORIES).filter((id) => id !== 'main--compact' && id !== 'lost--default');

function storybook(root, dir, ids, marker) {
  const entries = {};
  ids.forEach((id, i) => { entries[`e${i}`] = { id, type: 'story', name: id, importPath: './src/x.stories.tsx' }; });
  // A docs entry is no story and never counts as one in the before build.
  entries.docs = { id: 'icon--docs', type: 'docs', name: 'docs', importPath: './src/x.stories.tsx' };
  put(root, `${dir}/index.json`, { v: 5, entries });
  put(root, `${dir}/iframe.html`, `<!doctype html><title>${marker}</title>\n`);
  put(root, `${dir}/assets/${marker}.js`, `// ${marker}\n`);
}

// Each run starts without an earlier board unless `keep`, so a case is not decided by what a run before it left.
function board(root, args, keep, stories) {
  if (!keep) fs.rmSync(path.join(root, 'ui-board'), { recursive: true, force: true });
  const table = path.join(tmp('ui-board-changes-stub'), 'stub.json');
  fs.writeFileSync(table, JSON.stringify({ stories: stories || STORIES }));
  const r = cp.spawnSync(process.execPath, ['--require', STUB, BOARD, '--root', root, 'build', '--build-time', TIME, ...args],
    { encoding: 'utf8', cwd: root, env: Object.assign({}, process.env, { UI_BOARD_STUB: table, GIT_CONFIG_GLOBAL: path.join(__dirname, 'no-such-gitconfig') }) });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, out: path.join(root, 'ui-board') };
}
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const mainOf = (html) => html.slice(html.indexOf('<main>'), html.indexOf('</main>'));
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// The sections of the changes page: {path, level, states: [{name, html}]}.
function sections(html) {
  return mainOf(html).split('<section data-changes-entity').slice(1).map((s) => ({
    path: /<h2><a href="entities\/([^"]*)\.html">/.exec(s)[1],
    level: /\((base|block|screen|layout)\)<\/h2>/.exec(s)[1],
    html: s,
    states: s.split('<div data-changes-state>').slice(1).map((d) => ({ name: /<h3>(.*?)<\/h3>/.exec(d)[1], html: d })),
  }));
}
const tree = (dir) => {
  const out = {};
  const visit = (rel) => {
    for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === '' ? d.name : `${rel}/${d.name}`;
      if (d.isDirectory()) visit(child); else out[child] = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, child))).digest('hex');
    }
  };
  visit('');
  return JSON.stringify(Object.entries(out).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
};
const storyUrl = (dir, id) => `data-src="${dir}/iframe.html?id=${id}&amp;viewMode=story"`;

const root = w.world({ boardWidths: [390, 1280] });
storybook(root, 'sb', Object.keys(STORIES), 'after');
storybook(root, 'sb-before', BEFORE_IDS, 'before');

// ---- UI-BRD-90, UI-BRD-91: the page, its place, and the entities it lists
const plain = board(root, ['--storybook', 'sb', '--changes', 'main']);
eq('UI-BRD-90 the build with --changes on a branch that changes one element exits 0', 0, plain.status);
eq('UI-BRD-3 UI-BRD-90 and its last line is the count of entity pages', 'ui-board: wrote 10 entities', plain.stdout.trim().split('\n').pop());
check('UI-BRD-90 the output root holds changes.html and index.html', fs.existsSync(path.join(plain.out, 'changes.html')) && fs.existsSync(path.join(plain.out, 'index.html')));
eq('UI-BRD-90 index.html is the changes page: the same bytes as changes.html, so the link GitLab lists on the merge request opens on it', read(plain.out, 'changes.html'), read(plain.out, 'index.html'));
const page = read(plain.out, 'index.html');
check('UI-BRD-5 UI-BRD-90 the page is made by the page shell: the tree at its left holds every entity and the build time stands at its end', page.includes('<nav>') && page.includes(`Built ${TIME}`) && page.includes('href="entities/src/ui/base/controls/button.html"'));
eq('UI-BRD-91 the entities listed are the changed element and the screens and layouts that use it, transitively, each once, in byte order of path (a screen through a block, a screen of the same layout)', JSON.stringify(w.CHANGED_BY_ICON), JSON.stringify(sections(page).map((s) => s.path)));
eq('UI-BRD-91 each entity is listed with its level', JSON.stringify(['layout', 'screen', 'screen', 'screen', 'base']), JSON.stringify(sections(page).map((s) => s.level)));
check('UI-BRD-91 the block between the element and a screen is not listed unless it is itself changed, and no other element is', !sections(page).some((s) => s.path === P.summary || s.path === P.button || s.path === P.field));
check('UI-BRD-91 each entity links to its entity page', sections(page).every((s) => page.includes(`<a href="entities/${s.path}.html">${s.path}</a>`)));
eq('UI-BRD-94 for a verdict with components the cause line counts the entities listed', 1, mainOf(page).split('<p>Changed by this merge request: 5 entities.</p>').length - 1);
const links = [...mainOf(page).matchAll(/<a href="([^"]*)"/g)].map((m) => m[1]);
eq('UI-BRD-42 UI-BRD-90 in the content of the changes page the first link is the link to the delta page, after the cause line', 'delta.html', links[0]);
check('UI-BRD-90 and the cause line comes before it', mainOf(page).indexOf('Changed by this merge request') < mainOf(page).indexOf('href="delta.html"'));
check('UI-BRD-90 the page of a build with no --changes is no changes page: no changes.html, and an index.html as before', (() => {
  const r = board(root, ['--storybook', 'sb']);
  return r.status === 0 && !fs.existsSync(path.join(r.out, 'changes.html')) && read(r.out, 'index.html').includes('<h1>UI board</h1>') && !read(r.out, 'index.html').includes('data-changes-entity');
})());

// ---- UI-BRD-92, UI-BRD-93, UI-BRD-97: before and after frames
const withBefore = board(root, ['--storybook', 'sb', '--changes', 'main', '--before-storybook', 'sb-before', '--before-commit', SHA]);
eq('UI-BRD-92 the build with a before Storybook exits 0', 0, withBefore.status);const framed = sections(read(withBefore.out, 'index.html'));
const stateOf = (p, name) => framed.find((s) => s.path === p).states.find((s) => s.name === name).html;
check('UI-BRD-92 a state has a before frame onto the story of the same id in the copied before build and an after frame onto the copied build of the merge request, side by side', (() => {
  const h = stateOf(P.icon, 'default');
  return h.includes('<div class="pair">') && h.indexOf(storyUrl('storybook-before', 'icon--default')) < h.indexOf(storyUrl('storybook', 'icon--default')) && h.includes('<p>Before</p>') && h.includes('<p>After</p>')
    && h.includes('title="src/ui/base/controls/icon default (before)"') && h.includes('title="src/ui/base/controls/icon default (after)"');
})());
check('UI-BRD-92 UI-BRD-28 every state of every entity is shown: a screen by its own story, which shows it whole inside its layout', ['default', 'empty'].every((n) => stateOf(P.home, n).includes(storyUrl('storybook', `home--${n}`))) && stateOf(P.settings, 'default').includes(storyUrl('storybook', 'settings--default')));
eq('UI-BRD-92 the states of an entity are listed in the order of its passport', JSON.stringify(['default', 'empty']), JSON.stringify(framed.find((s) => s.path === P.home).states.map((s) => s.name)));
check('UI-BRD-92 both frames are iframes, never images: the changes page has no img element', !/<img\b/.test(mainOf(read(withBefore.out, 'index.html'))));
const NOT_IN = '<p class="note">Before: not available (not in the default-branch Storybook)</p>';
check('UI-BRD-93 a state whose story id is not in the before build has the line in place of the before frame, and its after frame stays', (() => {
  const h = stateOf(P.lost, 'default');
  return h.includes(NOT_IN) && !h.includes('storybook-before/') && h.includes(storyUrl('storybook', 'lost--default')) && !h.includes('<p>Before</p>');
})());
check('UI-BRD-93 the line is per state: the state of a layout that is new has it and its other state has a before frame', stateOf(P.main, 'compact').includes(NOT_IN) && stateOf(P.main, 'default').includes(storyUrl('storybook-before', 'main--default')));
check('UI-BRD-92 UI-BRD-27 the before build is copied below storybook-before/ byte for byte, and the build of the merge request below storybook/', tree(path.join(root, 'sb-before')) === tree(path.join(withBefore.out, 'storybook-before')) && tree(path.join(root, 'sb')) === tree(path.join(withBefore.out, 'storybook')));
check('UI-BRD-92 the page draws nothing and the board writes no image', !fs.readdirSync(withBefore.out, { recursive: true }).some((f) => /\.(png|jpg|jpeg|gif|webp)$/i.test(String(f))));
check('UI-BRD-97 with --before-storybook and --before-commit the one line names the first 8 characters of the commit, once, at the top of the entity list', (() => {
  const m = mainOf(read(withBefore.out, 'index.html'));
  return m.split('<p>Before: default branch at 01234567</p>').length === 2 && m.indexOf('Before: default branch at') < m.indexOf('<section data-changes-entity');
})());
const noCommit = board(root, ['--storybook', 'sb', '--changes', 'main', '--before-storybook', 'sb-before']);
check('UI-BRD-97 with --before-storybook and no --before-commit the line says the commit was not given', noCommit.status === 0 && mainOf(read(noCommit.out, 'index.html')).includes('<p>Before: default branch (commit not given)</p>'));

// with no before, with a reason, and with the default reason
const reasoned = board(root, ['--storybook', 'sb', '--changes', 'main', '--before-missing', 'the artifact has expired <b>']);
const reasonedSections = sections(read(reasoned.out, 'index.html'));
eq('UI-BRD-93 --before-missing gives every state of every entity the line with the reason, escaped', 7 + 0, reasonedSections.flatMap((s) => s.states).filter((s) => s.html.includes('<p class="note">Before: not available (the artifact has expired &lt;b&gt;)</p>')).length);
eq('UI-BRD-93 and no state of the page has a before frame', 0, reasonedSections.flatMap((s) => s.states).filter((s) => s.html.includes('storybook-before/')).length);
check('UI-BRD-93 UI-BRD-27 the after frames stay and the build copies no before directory', reasonedSections.every((s) => s.states.every((st) => st.html.includes('<p>After</p>'))) && !fs.existsSync(path.join(reasoned.out, 'storybook-before')) && reasoned.status === 0);
check('UI-BRD-97 a build with --changes and no before option is built as if --before-missing named the default reason', sections(page).flatMap((s) => s.states).every((st) => st.html.includes('<p class="note">Before: not available (no default-branch Storybook was given)</p>')));
check('UI-BRD-97 the marker file of a missing build gives its first line only', (() => {
  const r = board(root, ['--storybook', 'sb', '--changes', 'main', '--before-missing', 'first line\nsecond line\n']);
  const h = read(r.out, 'index.html');
  return r.status === 0 && h.includes('Before: not available (first line)') && !h.includes('second line');
})());
check('UI-BRD-92 an entry of the before index that is no story is no story of the before build', (() => {
  put(root, 'sb-docs/index.json', { v: 5, entries: { d: { id: 'icon--default', type: 'docs', name: 'docs' } } });
  put(root, 'sb-docs/iframe.html', '<!doctype html>\n');
  const r = board(root, ['--storybook', 'sb', '--changes', 'main', '--before-storybook', 'sb-docs']);
  return r.status === 0 && sections(read(r.out, 'index.html')).find((s) => s.path === P.icon).states[0].html.includes('(not in the default-branch Storybook)');
})());

// ---- UI-BRD-96: the width switch of an entity
const iconSection = framed.find((s) => s.path === P.icon).html;
const homeSection = framed.find((s) => s.path === P.home).html;
eq('UI-BRD-96 UI-BRD-79 the switch of a base element offers "page width" first and the listed widths, and no other', JSON.stringify(['', '390', '1280']), JSON.stringify([...iconSection.matchAll(/data-board-width="([^"]*)"/g)].map((m) => m[1])));
eq('UI-BRD-96 UI-BRD-79 the switch of a screen offers its viewport width first when it is not listed, then the listed ones', JSON.stringify(['640', '390', '1280']), JSON.stringify([...homeSection.matchAll(/data-board-width="([^"]*)"/g)].map((m) => m[1])));
check('UI-BRD-96 every listed entity has its own switch and the frames of a screen open at its viewport width, before and after alike', framed.every((s) => (s.html.match(/class="switcher"/g) || []).length === 1) && stateOf(P.home, 'default').split('style="width:640px"').length === 3);
check('UI-BRD-96 the page carries the script of the width switch of the changes page, and the width script of an entity page is not on it', page.includes('[data-changes-entity]') && !page.includes("querySelectorAll('[data-state-panel] iframe')"));
check('UI-BRD-96 a page of a platform with no boardWidths has no width switch, its frames opening at the viewport width of a screen', (() => {
  const r2 = w.world({});
  storybook(r2, 'sb', Object.keys(STORIES), 'after');
  const b = board(r2, ['--storybook', 'sb', '--changes', 'main']);
  const s = sections(read(b.out, 'index.html'));
  return b.status === 0 && !/data-board-width/.test(mainOf(read(b.out, 'index.html'))) && s.find((x) => x.path === P.home).html.includes('style="width:640px"');
})());

// ---- UI-BRD-91: a screen or a layout with a changed file of its own, with no changed element
const own = w.world({});
w.gitIn(own, 'checkout', '-q', 'main');
w.gitIn(own, 'checkout', '-q', '-b', 'own');
fs.appendFileSync(path.join(own, ...`${P.home}/design/samples/default.html`.split('/')), '<!-- changed -->\n');
w.commit(own, 'change a sample of a screen');
storybook(own, 'sb', Object.keys(STORIES), 'after');
const ownBuild = board(own, ['--storybook', 'sb', '--changes', 'main']);
eq('UI-BRD-91 a changed file in the folder of a screen lists the screen, and through "used in" its layout and the other screens of it, and no element', JSON.stringify([P.main, P.home, P.settings].sort()), JSON.stringify(sections(read(ownBuild.out, 'index.html')).map((s) => s.path)));
check('UI-BRD-94 the verdict is none here and the cause line still counts the entities listed', mainOf(read(ownBuild.out, 'index.html')).includes('<p>Changed by this merge request: 3 entities.</p>'));

// ---- UI-BRD-94: nothing visible changed, and a full run
const none = w.world({});
w.gitIn(none, 'checkout', '-q', 'main');
w.gitIn(none, 'checkout', '-q', '-b', 'none');
put(none, 'NOTES.txt', 'a note outside every UI root\n');
w.commit(none, 'a note');
const nothing = board(none, ['--changes', 'main']);
eq('UI-BRD-94 a merge request that changes nothing visible still exits 0', 0, nothing.status);
const nothingMain = mainOf(read(nothing.out, 'index.html'));
check('UI-BRD-94 the page says so with the cause line and lists no entity', nothingMain.includes('<p>Nothing visible changed.</p>') && !nothingMain.includes('data-changes-entity') && !nothingMain.includes('Changed by this merge request'));
check('UI-BRD-94 UI-BRD-90 the page is still the index.html and changes.html of the build', read(nothing.out, 'index.html') === read(nothing.out, 'changes.html'));
check('UI-BRD-97 and no commit line stands over an empty list', !nothingMain.includes('Before:'));

const full = w.world({});
w.gitIn(full, 'checkout', '-q', 'main');
w.gitIn(full, 'checkout', '-q', '-b', 'full');
put(full, '.claude/ui-linkage.json', { components: ['src'] });
w.commit(full, 'a configuration file');
storybook(full, 'sb', Object.keys(STORIES), 'after');
const fullOut = board(full, ['--storybook', 'sb', '--changes', 'main']);
const fullMain = mainOf(read(fullOut.out, 'index.html'));
eq('UI-BRD-94 a full run lists every screen and every layout of the build and no element on its own', JSON.stringify([P.main, P.home, P.lost, P.settings].sort()), JSON.stringify(sections(read(fullOut.out, 'index.html')).map((s) => s.path)));
check('UI-BRD-94 its cause line says so and is followed by one line per reason of the verdict, which names the configuration file', fullMain.includes('<p>Full run: every screen and layout is listed.</p>\n<p>.claude/ui-linkage.json: configuration (.claude/ui-linkage.json)</p>'));
check('UI-BRD-94 and carries no count of the changed entities', !fullMain.includes('Changed by this merge request'));

// ---- UI-BRD-90, UI-BRD-97: refusals, all exit 2 with one message and nothing written
const refused = (label, args, pattern, cwd) => {
  const target = cwd || root;
  fs.rmSync(path.join(target, 'ui-board'), { recursive: true, force: true });
  const r = board(target, args);
  eq(`${label}: exit 2`, 2, r.status);
  check(`${label}: one message on standard error naming the cause`, pattern.test(r.stderr) && r.stderr.trim().split('\n').length === 1, r.stderr);
  check(`${label}: nothing written and nothing printed`, !fs.existsSync(r.out) && r.stdout === '');
};
refused('UI-BRD-90 UI-AFF-7 a ref git cannot resolve', ['--storybook', 'sb', '--changes', 'no-such-ref'], /^ui-board: --changes "no-such-ref": .*no-such-ref/);
refused('UI-BRD-90 UI-AFF-7 a root that is no git work tree', ['--changes', 'main'], /^ui-board: --changes "main": .*not a git work tree/, (() => {
  const d = tmp('ui-board-changes-nogit');
  put(d, 'README.md', 'a project with no git work tree\n');
  return d;
})());
refused('UI-BRD-90 a ref that starts with a dash', ['--changes', '--force'], /^ui-board: invalid --changes "--force"/);
refused('UI-BRD-97 a --before-storybook that is no directory', ['--storybook', 'sb', '--changes', 'main', '--before-storybook', 'no-such-dir'], /^ui-board: --before-storybook .*no-such-dir is not a directory/);
refused('UI-BRD-97 a --before-storybook that holds no readable index.json', ['--storybook', 'sb', '--changes', 'main', '--before-storybook', 'sb-before/assets'], /^ui-board: --before-storybook .*has no readable index\.json/);
refused('UI-BRD-97 both before options at once', ['--storybook', 'sb', '--changes', 'main', '--before-storybook', 'sb-before', '--before-missing', 'x'], /^ui-board: --before-storybook and --before-missing cannot be given together/);
refused('UI-BRD-97 --before-commit with --before-missing', ['--storybook', 'sb', '--changes', 'main', '--before-commit', SHA, '--before-missing', 'x'], /^ui-board: --before-commit .*--before-missing/);
refused('UI-BRD-97 --before-commit with --before-missing, with or without --changes', ['--storybook', 'sb', '--before-commit', SHA, '--before-missing', 'x'], /^ui-board: --before-commit .*--before-missing/);
refused('UI-BRD-90 an option with no value', ['--storybook', 'sb', '--changes'], /^ui-board: option --changes needs a ref/);
check('UI-BRD-97 without --changes none of the before options has an effect: a --before-storybook that is no directory is no failure', (() => {
  const r = board(root, ['--storybook', 'sb', '--before-storybook', 'no-such-dir', '--before-commit', SHA]);
  return r.status === 0 && !fs.existsSync(path.join(r.out, 'changes.html')) && !fs.existsSync(path.join(r.out, 'storybook-before'));
})());

// ---- UI-BRD-2: a second build with --changes into the same --out inside the root succeeds, the earlier board being no entity
const rebuilt = board(root, ['--storybook', 'sb', '--changes', 'main'], false);
const rebuiltPage = read(rebuilt.out, 'changes.html');
const again = board(root, ['--storybook', 'sb', '--changes', 'main'], true);
eq('UI-BRD-2 the first build of the root with --changes is exit 0', 0, rebuilt.status);
eq('UI-BRD-2 a second build with --changes into the output directory that holds the earlier board inside the root is exit 0', 0, again.status);
check('UI-BRD-2 the second build lists the same changes page as the first: the copied passports of the earlier board are no entities', again.status === 0 && read(again.out, 'changes.html') === rebuiltPage, again.stderr);

// ---- UI-BRD-16: byte-identical builds of one tree
const a = board(root, ['--storybook', 'sb', '--changes', 'main', '--before-storybook', 'sb-before', '--before-commit', SHA]);
const aSnap = tree(a.out);
const b = board(root, ['--storybook', 'sb', '--changes', 'main', '--before-storybook', 'sb-before', '--before-commit', SHA]);
eq('UI-BRD-16 UI-BRD-81 two builds of the same tree with the same changes and before are byte-identical, the chosen width living in the script only', aSnap, tree(b.out));
check('UI-BRD-16 the page names no host, no absolute path and no time but the build time', !/[A-Za-z]:[\\/]|\/tmp\/|ui-board-changes-/.test(decode(read(a.out, 'index.html'))));

// ---- UI-PAL-38: a state with no visual on the changes page
{
  const hidden = w.world({ boardWidths: [390, 1280] });
  const file = `${P.icon}/design/icon.json`;
  const spec = JSON.parse(read(hidden, ...file.split('/')));
  spec.states = spec.states.concat({ name: 'hidden', noVisual: true });
  put(hidden, file, spec);
  w.commit(hidden, 'a state with no visual');
  const stories = Object.assign({ 'icon--hidden': { ds: 'DS-ICON', state: 'hidden' } }, STORIES);
  storybook(hidden, 'sb', Object.keys(stories), 'after');
  storybook(hidden, 'sb-before', Object.keys(stories), 'before');
  const r = board(hidden, ['--storybook', 'sb', '--changes', 'main', '--before-storybook', 'sb-before'], false, stories);
  eq('UI-PAL-38 the changes page of an element with such a state is built', 0, r.status);
  const states = (sections(read(r.out, 'index.html')).find((s) => s.path === P.icon) || { states: [] }).states;
  eq('UI-PAL-38 the changes page lists the state', JSON.stringify(['default', 'hidden']), JSON.stringify(states.map((s) => s.name)));
  const html = (states[1] || { html: '' }).html;
  check('UI-PAL-38 UI-BRD-92 it shows the line "no visual" in place of the two frames, also when the builds hold a story that names the state', html.includes('<p class="note">no visual</p>') && !html.includes('<iframe') && !html.includes('class="pair"') && !html.includes('Before'), html);
  check('UI-PAL-38 the other state keeps both its frames', (states[0] || { html: '' }).html.includes('<div class="pair">'));
}

finish('the changes page of the board lists the changed element and every screen and layout that uses it (through a block and through a layout), shows each state as a before frame and an after frame with the width switch of its entity, names a missing before per state or for the whole build, says that nothing visible changed, lists every screen and layout of a full run, and is exit 2 for a ref or a before it cannot read');
