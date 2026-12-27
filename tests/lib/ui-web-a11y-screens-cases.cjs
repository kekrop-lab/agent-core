// tests/lib/ui-web-a11y-screens-cases.cjs — the cases of tests/ui-web-a11y-screens.test.sh (facts UI-WA-90 to UI-WA-94,
// UI-WA-96): which listed screens a merge request run of the web accessibility gate scans. Every doubt has a case that
// scans, beside one that leaves a screen out. A change case is one commit on a throwaway git repository and is taken
// back before the next. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const TOOLING = path.join(fx.repo, 'stack', 'ui-web', 'tooling');
const TOOL = path.join(TOOLING, 'ui-web-a11y-screens.cjs');
const SELECT = path.join(TOOLING, 'ui-web-screenshots.cjs');
const { linkOf } = require(TOOL);
const webConfig = require(path.join(TOOLING, 'ui-web-config.cjs'));
const rnConfig = require(path.join(fx.repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-config.cjs'));

const HOME = 'src/features/profile/screens/home';
const ABOUT = 'src/features/profile/screens/about';
const SHELL = 'src/app/layouts/main';

// Two screens with their routes, their layout and the application that loads them.
function addApplication(w) {
  for (const [dir, route] of [[HOME, '/home'], [ABOUT, '/about/:id']]) {
    const name = path.posix.basename(dir);
    w(`${dir}/design/samples/default.html`, '<p></p>\n');
    w(`${dir}/design/${name}.json`, { level: 'screen', route, layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }] });
    w(`${dir}/${name}.page.ts`, `export const ${name}Page = 1;\n`);
  }
  w(`${HOME}/state.ts`, 'export const state = 1;\n');
  w(`${HOME}/home.page.ts`, "import { state } from './state';\nexport const homePage = state;\n");
  w(`${SHELL}/design/samples/default.html`, '<p></p>\n');
  w(`${SHELL}/design/main.json`, { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: `${SHELL}/design/samples/default.html` }] });
  w(`${SHELL}/shell.ts`, 'export const shell = 1;\n');
  w('index.html', '<script type="module" src="/src/main.ts"></script>\n');
  w('src/main.ts', "import './features/profile/screens/home/home.page';\nimport './features/profile/screens/about/about.page';\nimport './app/layouts/main/shell';\n");
  w('tools/setup.js', 'return 1;\n');
}

function repository(screens, prefix = '') {
  const root = fx.project({});
  const at = prefix === '' ? root : path.join(root, prefix);
  if (prefix !== '') {
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(at, { recursive: true });
    put(root, '.claude/project-layout.json', { appRoot: prefix });
    put(root, '.claude/ui-affected.json', { tokens: ['design/tokens'], roots: ['design/style'] });
  }
  addApplication((rel, text) => put(at, rel, text));
  put(root, '.claude/ui-web.json', { viewport: '640x480', screens });
  fx.git(root, 'init', '-q');
  fx.commitAll(root, 'base');
  fx.git(root, 'tag', 'base');
  return root;
}

// Commits the changes, runs the tool on `select` (a text, or null for the real select of the web layer) and takes them back.
function choose(root, changes, select, target = 'base') {
  for (const [rel, text] of Object.entries(changes)) {
    if (text === null) fs.rmSync(path.join(root, ...rel.split('/')));
    else put(root, rel, text);
  }
  if (Object.keys(changes).length > 0) fx.commitAll(root, 'change');
  let text = select;
  if (text === null) {
    const s = run(SELECT, ['select', '--target', 'base', '--root', root]);
    check('the real select of the fixture runs', s.status === 0, s.stderr);
    text = s.stdout;
  }
  put(root, 'out/select.txt', text);
  const r = run(TOOL, ['--select', path.join(root, 'out/select.txt'), '--out', path.join(root, 'out/screens.txt'), '--root', root].concat(target === null ? [] : ['--target', target]));
  const ids = r.status === 0 ? fs.readFileSync(path.join(root, 'out/screens.txt'), 'utf8').split('\n').filter(Boolean).join(' ') : '';
  fx.git(root, 'reset', '-q', '--hard', 'base');
  fx.git(root, 'clean', '-qfd');
  return { status: r.status, stderr: r.stderr, ids, lines: r.stdout.trim().split('\n'), select: text };
}
const lineOf = (r, start) => r.lines.filter((l) => l.startsWith(start)).join('\n');
const EVERY = 'ui-web-a11y: every listed screen selected: ';

// ---- UI-WA-90, UI-WA-92, UI-WA-93, UI-WA-96: which entries are linked, and what is left out --------------------------
{
  const root = repository([
    { id: 'home', path: '/home' },
    { id: 'about', path: '/about/42?tab=1#top' },
    { id: 'hash', path: '/#/home' },
    { id: 'none', path: '/nothing' },
    { id: 'steps', path: '/home', steps: [{ click: '#a' }] },
    { id: 'setup', path: '/home', setup: 'tools/setup.js' },
    { id: 'state-steps', path: '/home', states: [{ name: 'a' }, { name: 'b', steps: [{ press: 'Enter' }] }] },
    { id: 'two-states', path: '/home', states: [{ name: 'a' }, { name: 'b', path: '/about/1' }] },
    { id: 'bad-state', path: '/home', states: [{ name: 'a' }, { name: 'b', path: '/gone' }] },
    { id: 'keyed', path: '/nothing', steps: [{ click: '#a' }], entities: [HOME] },
    { id: 'keyed-bad', path: '/home', entities: [HOME, 'src/nope'] },
    { id: 'keyed-layout', path: '/home', entities: [SHELL] },
  ]);
  const r = choose(root, {}, `DS-BTN\nscreen ${ABOUT}\n`);
  eq('UI-WA-93 an unlinked entry is always selected, a linked one only with one of its screens on a screen line', 'about hash none steps setup state-steps two-states bad-state keyed-bad keyed-layout', r.ids);
  eq('UI-WA-96 each unlinked entry is named once with its reason', [
    'hash always selected: the path /#/home matches no screen',
    'none always selected: the path /nothing matches no screen',
    'steps always selected: it has steps or setup',
    'setup always selected: it has steps or setup',
    'state-steps always selected: it has steps or setup',
    'bad-state always selected: the path /gone matches no screen',
    'keyed-bad always selected: the value of "entities" "src/nope" is no screen',
    `keyed-layout always selected: the value of "entities" "${SHELL}" is no screen`,
  ].map((l) => `ui-web-a11y: screen ${l}`).join('\n'), r.lines.filter((l) => l.includes(' always selected: ')).join('\n'));
  eq('UI-WA-96 the count line and the entries left out', 'ui-web-a11y: screens: 10 of 12 selected, 2 left out\nui-web-a11y: screen home left out\nui-web-a11y: screen keyed left out', r.lines.slice(-3).join('\n'));
  eq('UI-WA-96 nothing widens here', '', lineOf(r, EVERY));
  const home = choose(root, {}, `screen ${HOME}\n`);
  check('UI-WA-92 UI-WA-93 `entities` scans the entry when its screen is selected', home.ids.split(' ').includes('keyed') && !home.ids.split(' ').includes('about'), home.ids);
  const all = choose(root, { 'package-lock.json': '{}' }, '', null);
  eq('UI-WA-93 without a target (a push, a release) every listed screen is scanned', 12, all.ids.split(' ').length);
  eq('UI-WA-96 and the only lines are the count', 'ui-web-a11y: screens: 12 of 12 selected, 0 left out', all.lines.join('\n'));
}

// ---- with the real select: a changed module of one screen, a changed layout, a full run --------------------------------
{
  const root = repository([{ id: 'home', path: '/home' }, { id: 'about', path: '/about/1' }]);
  const one = choose(root, { [`${HOME}/state.ts`]: 'export const state = 2;\n' }, null);
  eq('UI-WA-93 a changed module of one screen scans that listed screen and not the other', 'home', one.ids);
  eq('UI-WA-96 and names the one left out', 'ui-web-a11y: screen about left out', lineOf(one, 'ui-web-a11y: screen '));
  const layout = choose(root, { [`${SHELL}/shell.ts`]: 'export const shell = 2;\n' }, null);
  eq('UI-WA-93 a changed layout scans the screens that name it', 'home about', layout.ids);
  eq('UI-WA-93 a change that reaches no screen leaves every linked entry out', '', choose(root, { 'README.md': 'x\n' }, null).ids);
  const full = choose(root, { '.claude/ui-affected.json': { tokens: ['design/tokens'], roots: ['design/style', 'tools'] } }, null);
  eq('UI-WA-93 UI-WA-94 a changed affected config is a full run and not accounted for: every listed screen', 'home about', full.ids);
}

// ---- UI-WA-94: the paths the selection does not account for ---------------------------------------------------------
{
  const root = repository([{ id: 'home', path: '/home' }]);
  put(root, '.claude/ui-affected.json', { tokens: ['design/tokens'], roots: ['design/style', 'server/walked'], ignore: ['e2e'] });
  put(root, '.claude/ui-linkage.json', { components: ['src'] });
  put(root, 'public/old.png', 'x');
  fx.commitAll(root, 'config');
  fx.git(root, 'tag', '-f', 'base');
  for (const p of ['package-lock.json', 'package.json', '.gitlab-ci.yml', '.claude/ui-web.json', '.claude/ui-linkage.json', 'public/logo.png', 'server/main.js', 'tools/setup.js', 'index.html', 'srcx/a.ts', 'e2ex/a.ts', 'designx/a.txt', 'a.spec/x.js', 'docs/facts.json']) {
    const r = choose(root, { [p]: p === '.claude/ui-web.json' ? '{"screens":[{"id":"home","path":"/home"}]}\n' : '{}\n' }, '');
    eq(`UI-WA-94 ${p} scans every listed screen`, `home|${EVERY}${p} is not accounted for by the selection`, `${r.ids}|${lineOf(r, EVERY)}`);
  }
  eq('UI-WA-94 a deleted file outside every UI root scans every listed screen', 'home', choose(root, { 'public/old.png': null }, '').ids);
  for (const p of ['src/util/a.ts', 'server/walked/a.js', `${HOME}/design/x.css`, 'tools/a.spec.ts', 'server/a.test.js', 'e2e/run.js', 'CHANGES.md', 'server/notes.md', 'docs/facts.lock', '.storybook/preview.js', 'mobile/.rnstorybook/main.js', 'design/notes/a.txt']) {
    const r = choose(root, { [p]: '{}\n' }, '');
    eq(`UI-WA-94 ${p} is accounted for`, '|', `${r.ids}|${lineOf(r, EVERY)}`);
  }
  eq('UI-WA-96 the first path in byte order is named', `${EVERY}Zz.txt is not accounted for by the selection`, lineOf(choose(root, { 'a.txt': 'a', 'Zz.txt': 'z' }, ''), EVERY));
  const own = choose(root, { '.claude/docs-facts.json': { lockPath: 'meta/lock' }, '.claude/ui-design.json': { designDir: 'art' } }, '');
  eq('UI-WA-94 a changed .claude config is not accounted for', 'home', own.ids);
  put(root, '.claude/docs-facts.json', { lockPath: 'meta/lock' });
  put(root, '.claude/ui-design.json', { designDir: 'art' });
  fx.commitAll(root, 'own places');
  fx.git(root, 'tag', '-f', 'base');
  eq('UI-WA-94 the fact lock and the design directory are those the project names', '', choose(root, { 'meta/lock': '{}', 'art/a.png': 'x' }, '').ids);
  eq('UI-WA-94 and the default places are then ordinary paths', 'home', choose(root, { 'design/notes/a.txt': 'x' }, '').ids);
  const bad = choose(root, {}, '', 'no-such-ref');
  check('a target git cannot resolve fails the run', bad.status === 1 && bad.stderr.startsWith('ui-web-a11y: git diff against "no-such-ref" failed'), `${bad.status} ${bad.stderr}`);
  eq('a --target that git would read as an option is a usage error', 2, choose(root, {}, '', '-x').status);
}
{
  const root = repository([{ id: 'home', path: '/home' }], 'app');
  eq('UI-WA-94 with an application root a change outside it scans every listed screen', `${EVERY}.gitlab-ci.yml is not accounted for by the selection`, lineOf(choose(root, { '.gitlab-ci.yml': 'a: 1\n' }, ''), EVERY));
  eq('UI-WA-94 a path below it is judged relative to it', '|', ((r) => `${r.ids}|${lineOf(r, EVERY)}`)(choose(root, { 'app/src/util/a.ts': 'export const a = 1;\n', 'app/design/x.txt': 'x' }, '')));
  eq('UI-WA-94 and one outside its UI roots is named relative to it', `${EVERY}public/a.png is not accounted for by the selection`, lineOf(choose(root, { 'app/public/a.png': 'x' }, ''), EVERY));
}

// ---- UI-WA-93: a selected layout that no screen passport names -------------------------------------------------------
{
  const root = repository([{ id: 'home', path: '/home' }]);
  const named = choose(root, {}, `layout ${SHELL}\n`);
  eq('UI-WA-93 a selected layout that a passport names widens nothing', '|', `${named.ids}|${lineOf(named, EVERY)}`);
  const orphan = choose(root, {}, 'layout src/app/layouts/side\n');
  eq('UI-WA-93 UI-WA-96 a selected layout that no passport names scans every listed screen', `home|${EVERY}layout src/app/layouts/side is named by no screen passport`, `${orphan.ids}|${lineOf(orphan, EVERY)}`);
  const both = choose(root, { 'zz.txt': 'x' }, 'layout src/app/layouts/side\n');
  eq('UI-WA-96 the first of a path and a layout in byte order is named', `${EVERY}layout src/app/layouts/side is named by no screen passport`, lineOf(both, EVERY));
}

// ---- UI-WA-91: how a route matches a path ----------------------------------------------------------------------------
{
  const link = (routes, at) => {
    const l = linkOf({ id: 'x', path: at, steps: [] }, routes.map((route, i) => ({ path: `s${i}`, route })));
    return l.entities === undefined ? l.reason.replace(/^.* matches (.*) screen$/, '$1') : l.entities.join(' ');
  };
  for (const [label, routes, at, want] of [
    ['a literal route, its leading slash optional', ['home'], '/home', 's0'],
    ['a trailing slash of either side', ['/home/'], '/home', 's0'],
    ['the root', ['/'], '/', 's0'],
    ['a parameter', ['/a/:id'], '/a/7', 's0'],
    ['an empty segment for a parameter', ['/a/:id'], '/a//', 'no'],
    ['another segment count', ['/a/:id'], '/a/7/edit', 'no'],
    ['another case', ['/home'], '/Home', 'no'],
    ['a query of the path', ['/home'], '/home?x=1', 's0'],
    ['a query of the route', ['/home?tab=:tab'], '/home', 's0'],
    ['a plain fragment', ['/home'], '/home#part', 's0'],
    ['a fragment that routes', ['/'], '/#/home', 'no'],
    ['a hashbang', ['/'], '/#!home', 'no'],
    ['two screens of one route', ['/home', '/home'], '/home', 'more than one'],
    ['a parameter beside a literal', ['/a/new', '/a/:id'], '/a/new', 'more than one'],
    ['the fallback `*`', ['/home', '*'], '/home', 's0'],
    ['the fallback `**`', ['/home', '**'], '/home', 's0'],
    ['the fallback `/*`', ['/home', '/*'], '/home', 's0'],
    ['the fallback alone links nothing', ['**'], '/home', 'no'],
    ['a wildcard behind a literal', ['/files/*', '/files/a'], '/files/a', 'more than one'],
    ['a wildcard it does not reach', ['/files/*', '/home'], '/home', 's1'],
    ['the path a wildcard begins with', ['/files/**', '/home'], '/files', 'more than one'],
    ['an optional parameter', ['/docs/:id?'], '/docs', 'more than one'],
    ['an optional parameter behind a segment', ['/:lang?/about'], '/about', 'more than one'],
    ['an optional segment before any literal reaches every path', ['/:lang?', '/home'], '/home', 'more than one'],
    ['brackets', ['/u/[id]', '/home'], '/u/1', 'more than one'],
    ['braces', ['/u/{id}'], '/u/1', 'more than one'],
    ['parentheses', ['(.*)', '/home'], '/home', 'more than one'],
    ['text joined to a parameter', ['/u/file-:id'], '/u/file-1', 'more than one'],
    ['a suffix on a parameter', ['/u/:id.json'], '/u/1.json', 'more than one'],
    ['a repeated parameter', ['/u/:id+'], '/u/1/2', 'more than one'],
    ['a dollar parameter', ['/u/$id'], '/u/1', 'more than one'],
    ['a construct behind a parameter', ['/:team/x/*', '/home'], '/a/x/y', 'more than one'],
    ['a passport whose route cannot be read', ['/home', undefined], '/home', 'more than one'],
  ]) eq(`UI-WA-91 ${label}`, want, link(routes, at));
}

// ---- UI-WA-92: the key `entities` -----------------------------------------------------------------------------------
{
  const root = repository([]);
  const load = (module, rel, entities) => {
    put(root, rel, { screens: [{ id: 'a', path: '/', entities }] });
    try { return module.loadConfig(root).screens[0]; } catch (e) { if (!(e instanceof module.ConfigError)) throw e; return e.message; }
  };
  for (const [label, value] of [['a string', HOME], ['an empty array', []], ['an empty string', ['']], ['a number', [1]], ['a repeated value', [HOME, HOME]]]) {
    const r = load(webConfig, '.claude/ui-web.json', value);
    check(`UI-WA-92 ${label} is a bad config naming the key`, typeof r === 'string' && r.includes('key "entities" must be a non-empty array of distinct non-empty strings'), JSON.stringify(r));
  }
  eq('UI-WA-92 a valid list is read', JSON.stringify([HOME, ABOUT]), JSON.stringify(load(webConfig, '.claude/ui-web.json', [HOME, ABOUT]).entities));
  const rn = load(rnConfig, '.claude/ui-react-native.json', [HOME]);
  check('UI-WA-92 in the React Native config it stays an unknown key', typeof rn === 'string' && rn.includes('unknown key "entities"'), JSON.stringify(rn));
}

finish('ui-web-a11y-screens - the link of a listed screen by route or by `entities`, the doubts that scan every screen, and the job log lines');
