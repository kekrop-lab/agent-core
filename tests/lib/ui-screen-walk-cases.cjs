// tests/lib/ui-screen-walk-cases.cjs — the cases of tests/ui-screen-walk.test.sh (facts UI-AFF-38 to UI-AFF-46, UI-AFF-15, UI-AFF-16,
// UI-AFF-26, UI-AFF-29, UI-AFF-37, UI-WEB-287, UI-WEB-627, UI-WEB-628). Every "full run" and "every screen" clause has a case that fails
// without it, beside a screen that is found. A case is one commit on a throwaway git repository and is taken back before the next.
// Entities are neutral. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { eq, put, run, tmp, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const AFFECTED = path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-affected.cjs');
const WEB = path.join(stackDir(), 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const RN = path.join(stackDir(), 'ui-react-native', 'tooling', 'ui-rn-screenshots.cjs');

const PROFILE = 'src/features/profile';
const SHOP = 'src/features/shop';
const HOME = `${PROFILE}/screens/home`;
const ABOUT = `${PROFILE}/screens/about`;
const LIST = `${SHOP}/screens/list`;
const SHELL = 'src/app/layouts/shell';
const CARD = 'src/card/card.ts';

const HOME_PAGE = `${HOME}/home.page.ts`;
const component = (body, name, extra) => `import { Component } from '@angular/core';\n${body}@Component({ selector: 'x-${name.toLowerCase()}', ${extra || "template: ''"} })\nexport class ${name} {}\n`;

// An application with lazy routes of both kinds, feature barrels that re-export screens, routes and models, a helper with its own
// template, a card component and a context module that the root provides.
function files() {
  return {
    'index.html': '<app-root></app-root>\n<script type="module" src="/src/main.ts"></script>\n',
    'package.json': { name: 'fixture', dependencies: { '@angular/core': '1', '@angular/platform-browser': '1', '@angular/router': '1', react: '1', 'react-router': '1' } },
    'src/main.ts': "import { bootstrapApplication } from '@angular/platform-browser';\nimport { routes } from './app/app.routes';\nimport { config } from './app/app.config';\nbootstrapApplication(routes, config);\n",
    'src/app/app.routes.ts': "import type { Routes } from '@angular/router';\nexport const routes: Routes = [\n  { path: '', loadComponent: () => import('../features/profile').then((m) => m.HomePage) },\n  { path: 'about', loadComponent: () => import('../features/profile').then(({ AboutPage }) => AboutPage) },\n  { path: 'shop', loadChildren: () => import('../features/shop').then(m => m.SHOP_ROUTES) },\n];\n",
    'src/app/app.config.ts': "import { provideContext } from '../shared/context';\nexport const config = { providers: [provideContext] };\n",
    'src/shared/context.ts': "export const provideContext = 1;\n",
    [`${PROFILE}/index.ts`]: "export * from './screens/home/home.page';\nexport * from './screens/about/about.page';\nexport * from './model';\n",
    [`${PROFILE}/model.ts`]: 'export interface Profile { id: string }\nexport const emptyProfile = { id: \'\' };\n',
    [HOME_PAGE]: component("import { emptyProfile } from '../../model';\nimport { homeState } from './home.state';\nimport { Hint } from '../../helper/hint';\nimport { Card } from '../../../../card/card';\nimport { cardModel } from '../../../../shared/card-model';\nimport type { Shape } from './home.types';\n", 'HomePage', "templateUrl: './home.page.html'"),
    [`${HOME}/home.page.html`]: '<x-hint></x-hint>\n',
    [`${HOME}/home.state.ts`]: 'export const homeState = 1;\n',
    [`${HOME}/home.types.ts`]: 'export interface Shape { a: string }\n',
    [`${ABOUT}/about.page.ts`]: component('', 'AboutPage'),
    [`${PROFILE}/helper/hint.ts`]: component('', 'Hint', "templateUrl: './hint.html'"),
    [`${PROFILE}/helper/hint.html`]: '<p>hint</p>\n',
    [`${SHOP}/index.ts`]: "export { SHOP_ROUTES } from './shop.routes';\nexport * from './screens/list/list.page';\n",
    [`${SHOP}/shop.routes.ts`]: "import type { Routes } from '@angular/router';\nimport { ListPage } from './screens/list/list.page';\nexport const SHOP_ROUTES: Routes = [{ path: '', component: ListPage }];\n",
    [`${LIST}/list.page.ts`]: component('', 'ListPage'),
    [`${SHELL}/shell.ts`]: component('', 'Shell', "template: '<router-outlet></router-outlet>'"),
    [CARD]: "// implements DS-CARD@1\nimport { cardModel } from '../shared/card-model';\nexport const Card = cardModel;\n",
    'src/shared/card-model.ts': 'export const cardModel = 1;\n',
  };
}

const ELEMENT = { level: 'base', id: 'DS-CARD', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: 'src/ui/base/controls/card/design/samples/default.html' }], events: [], textSlots: [], styles: ['src/ui/base/controls/card/design/card.css'] };

function project(prefix) {
  const root = tmp('ui-screen-walk');
  const w = (rel, text) => put(root, `${prefix}${rel}`, text);
  w('src/ui/base/controls/card/design/card.json', ELEMENT);
  w('src/ui/base/controls/card/design/card.css', '.card { }\n');
  w('src/ui/base/controls/card/design/samples/default.html', '<div data-ds="DS-CARD@1">x</div>\n');
  for (const [dir, level] of [[HOME, 'screen'], [ABOUT, 'screen'], [LIST, 'screen'], [SHELL, 'layout']]) {
    const name = path.posix.basename(dir);
    const states = [{ name: 'default', sample: `${dir}/design/samples/default.html` }];
    w(`${dir}/design/samples/default.html`, '<p></p>\n');
    w(`${dir}/design/${name}.json`, level === 'screen' ? { level, route: `/${name}`, layout: 'shell', builtFrom: ['DS-CARD'], states } : { level, slots: [{ name: 'content', blocks: [] }], states });
  }
  for (const [rel, text] of Object.entries(files())) w(rel, text);
  w('.claude/ui-affected.json', { tokens: ['design/tokens'], roots: ['design/style'] });
  w('.claude/ui-web.json', { viewport: '640x480' });
  w('.claude/ui-react-native.json', { viewport: '390x844' });
  fx.git(root, 'init', '-q');
  fx.commitAll(root, 'base');
  fx.git(root, 'tag', 'base');
  return root;
}

const R = project('');
const reset = (root) => { fx.git(root, 'reset', '-q', '--hard', 'base'); fx.git(root, 'clean', '-fdq'); };
function apply(root, changes) {
  for (const [rel, text] of Object.entries(changes)) {
    if (text === null) fs.rmSync(path.join(root, ...rel.split('/')), { recursive: true, force: true });
    else put(root, rel, text);
  }
}
// `setup` forms the target commit, `change` the commit judged.
function variant(setup, change, root = R) {
  reset(root);
  apply(root, setup);
  if (Object.keys(setup).length > 0) fx.commitAll(root, 'setup');
  fx.git(root, 'tag', '-f', 'target');
  apply(root, change);
  fx.commitAll(root, 'change');
}
const ask = (root = R) => run(AFFECTED, ['--root', root, '--target', 'target']);
const out = (...lines) => `${lines.join('\n')}\n`;
const screens = (...list) => out('components', ...list.map((s) => `${s === SHELL ? 'layout' : 'screen'} ${s}`));
const EVERY = [SHELL, ABOUT, HOME, LIST];
const EVERY_OUT = screens(...EVERY);
const full = (file, why) => out('full run', `reason: ${file}: ${why}`);
const touched = (rel, text) => `${text === undefined ? files()[rel] : text}// changed\n`;

function expect(label, expected, changed, setup = {}) {
  const change = typeof changed === 'string' ? { [changed]: touched(changed, setup[changed]) } : changed;
  variant(setup, change);
  const r = ask();
  eq(label, expected, r.status === 0 ? r.stdout : `exit ${r.status}: ${r.stderr}`);
  return r;
}

const STATE = `${HOME}/home.state.ts`;
const MODEL = `${PROFILE}/model.ts`;
const CTX = 'src/shared/context.ts';
const ROUTES = `${SHOP}/shop.routes.ts`;
const BARREL = `${PROFILE}/index.ts`;

// ---- what a change selects (UI-AFF-38, UI-AFF-39, UI-AFF-40) -------------------------------------------------
expect('UI-AFF-38 UI-AFF-39 UI-AFF-29 the state module of one screen selects that screen and no element', screens(HOME), STATE);
expect('UI-AFF-40 UI-AFF-41 a model behind a feature barrel selects the screen that takes it, not its neighbours', screens(HOME), MODEL);
expect('UI-AFF-38 UI-AFF-39 UI-AFF-37 a module of a component and of a screen selects the component and the screen', out('components', CARD, `screen ${HOME}`), 'src/shared/card-model.ts');
expect('UI-AFF-39 UI-AFF-29 a type-only module selects its one screen', screens(HOME), `${HOME}/home.types.ts`);
expect('UI-AFF-26 a template of a helper component selects the screen that renders it', screens(HOME), `${PROFILE}/helper/hint.html`);
expect('UI-AFF-26 the template of a screen selects that screen', screens(HOME), `${HOME}/home.page.html`);
expect('UI-AFF-15 a stylesheet of a screen folder is still a full run', full(`${HOME}/home.page.css`, `unclassified under UI root (src)`), { [`${HOME}/home.page.css`]: 'a {}\n' });
expect('UI-AFF-42 a route file under the root names the screens it loads', screens(LIST), ROUTES);
expect('UI-AFF-42 a feature barrel under the root names the screens it loads', screens(ABOUT, HOME), BARREL);
expect('UI-AFF-42 a barrel that loads no screen names every screen and layout', EVERY_OUT, 'src/shared/barrel.ts',
  { 'src/shared/barrel.ts': "export * from './context';\n", 'src/app/app.config.ts': "import { provideContext } from '../shared/barrel';\nexport const config = { providers: [provideContext] };\n" });
expect('UI-AFF-42 a context module the root provides selects every screen', EVERY_OUT, CTX);
expect('UI-AFF-42 a route file that wraps names every screen', EVERY_OUT, ROUTES, { [ROUTES]: `${files()[ROUTES]}export const wrap = '<router-outlet></router-outlet>';\n` });
expect('UI-AFF-42 a root file that is neither barrel nor route file names every screen', EVERY_OUT, 'src/app/app.config.ts');
expect('UI-AFF-42 a screen that wraps names every screen when it changes', EVERY_OUT, HOME_PAGE, { [`${HOME}/home.page.html`]: '<router-outlet></router-outlet>\n' });
expect('UI-AFF-42 a module of a screen that wraps goes on to the root', EVERY_OUT, STATE, { [`${HOME}/home.page.html`]: '<router-outlet></router-outlet>\n' });
expect('UI-AFF-42 a module of a layout names the layout alone', screens(SHELL), 'src/app/layouts/shell/shell.state.ts',
  { 'src/app/layouts/shell/shell.state.ts': 'export const s = 1;\n', [`${SHELL}/shell.ts`]: `import { s } from './shell.state';\n${files()[`${SHELL}/shell.ts`]}` });
const wrapped = (file, wrapper, expected, label) => expect(label, expected, `${HOME}/wrap.state.ts`, {
  [`${HOME}/wrap.state.ts`]: 'export const w = 1;\n',
  [`${HOME}/${file}`]: `import { w } from './wrap.state';\n${wrapper}`,
  'src/app/app.config.ts': `${files()['src/app/app.config.ts']}import '../features/profile/screens/home/wrap';\n`,
});
wrapped('wrap.tsx', 'export const A = () => <Outlet />;\n', EVERY_OUT, 'UI-WEB-630 UI-AFF-42 a screen with an Outlet wraps');
wrapped('wrap.ts', 'export const A = () => useOutlet();\n', EVERY_OUT, 'UI-WEB-630 a screen that names useOutlet wraps');
wrapped('wrap.tsx', 'export const A = () => <Ctx.Provider value={1}><p /></Ctx.Provider>;\n', screens(HOME), 'UI-WEB-630 a provider inside a screen wraps its own content alone');
wrapped('wrap.tsx', 'export const A = ({ children }) => <div>{children}</div>;\n', screens(HOME), 'UI-WEB-630 children inside a screen wrap its own content alone');

// a screen wraps as a whole: what its folder draws around the routed screens selects them all
const OUTLET = { [`${HOME}/home.page.html`]: '<x-menu></x-menu><router-outlet></router-outlet>\n' };
const around = {
  ...OUTLET,
  [`${HOME}/menu.ts`]: component("import { items } from './items';\n", 'Menu'),
  [`${HOME}/items.ts`]: 'export const items = 1;\n',
  [HOME_PAGE]: `import { Menu } from './menu';\n${files()[HOME_PAGE]}`,
};
expect('UI-WEB-630 UI-AFF-42 a helper component of a wrapping screen names every screen', EVERY_OUT, `${HOME}/menu.ts`, around);
expect('UI-WEB-630 a helper of a helper in a wrapping screen names every screen', EVERY_OUT, `${HOME}/items.ts`, around);

// ---- a route file that wraps (UI-WEB-630) --------------------------------------------------------------------
for (const [label, extra] of [
  ['a provider element', "export const wrap = '<app.Provider>';\n"],
  ['useOutlet', 'export const wrap = () => useOutlet();\n'],
  ['children', "export const wrap = '<ng-content></ng-content>';\n"],
]) expect(`UI-WEB-630 a route file that wraps by ${label} names every screen`, EVERY_OUT, ROUTES, { [ROUTES]: `${files()[ROUTES]}${extra}` });

// ---- barrels that are not narrowed (UI-AFF-40, UI-AFF-41) ---------------------------------------------------
const widened = screens(ABOUT, HOME);
// loud: every importer of the barrel is climbed to, the lazy route table included, so the model is application-wide
expect('UI-AFF-41 a re-exported module that runs something at load is not narrowed', EVERY_OUT, MODEL, { [MODEL]: `${files()[MODEL]}register();\n` });
expect('UI-AFF-41 a side effect assignment at load is not narrowed', EVERY_OUT, MODEL, { [MODEL]: `${files()[MODEL]}window.flag = 1;\n` });
expect('UI-AFF-41 a call of a project function at load is not narrowed', EVERY_OUT, MODEL, { [MODEL]: `${files()[MODEL]}function make() { return 1; }\nexport const made = make();\n` });
expect('UI-AFF-41 a call of a package stays quiet', screens(HOME), MODEL, { [MODEL]: `${files()[MODEL]}import { create } from '@angular/core';\nexport const store = create(() => init());\n` });
expect('UI-AFF-40 an importer that takes every name is climbed to', widened, MODEL, { [`${ABOUT}/about.page.ts`]: component("import * as all from '../..';\n", 'AboutPage') });
expect('UI-AFF-40 a re-export of a sibling adds no importer of this module', screens(HOME), MODEL, { [`${PROFILE}/other.ts`]: 'export const other = 1;\n', [BARREL]: `${files()[BARREL]}export * from './other';\n` });
expect('UI-AFF-40 a barrel changed itself has all its importers', widened, BARREL);
expect('UI-AFF-40 nested and renamed barrels are followed by the name given', screens(HOME), `${PROFILE}/deep/leaf.ts`, {
  [`${PROFILE}/deep/leaf.ts`]: 'export const leaf = 1;\n',
  [`${PROFILE}/deep/index.ts`]: "export { leaf as fresh } from './leaf';\n",
  [BARREL]: `${files()[BARREL]}export * from './deep';\n`,
  [HOME_PAGE]: `${files()[HOME_PAGE]}import { fresh } from '../..';\n`,
});
expect('UI-AFF-40 a default re-export is followed under its new name', screens(HOME), `${PROFILE}/def.ts`, {
  [`${PROFILE}/def.ts`]: 'export default 1;\n',
  [BARREL]: `${files()[BARREL]}export { default as one } from './def';\n`,
  [HOME_PAGE]: `${files()[HOME_PAGE]}import { one } from '../..';\n`,
});

// ---- the doubts (UI-AFF-46), each beside a screen that is found ----------------------------------------------
const CARD_MODEL = 'src/shared/card-model.ts';
const lost = { 'src/shared/lost.ts': "import { a } from './nowhere';\n" };
expect('UI-AFF-46 UI-AFF-16 an unresolved import anywhere is a full run that names it', full(STATE, 'unfollowed load (src/shared/lost.ts: ./nowhere)'), STATE, lost);
expect('UI-AFF-46 a load with no fixed target is a full run', full(STATE, 'unfollowed load (src/shared/lost.ts: import() with a non-literal argument)'), STATE,
  { 'src/shared/lost.ts': 'export const load = (x) => import(x);\n' });
expect('UI-AFF-46 with a component above the file every screen is named instead', out('components', CARD, ...EVERY.map((s) => `${s === SHELL ? 'layout' : 'screen'} ${s}`)), CARD_MODEL, lost);

// The link comes out of the index: a real link where the file system has them, else a text file git still records as a link. A file written
// in its place would be added as a plain one where links are real.
function link() {
  const sha = cp.execFileSync('git', ['-C', R, 'hash-object', '-w', '--stdin'], { input: '../shared/context.ts', encoding: 'utf8' }).trim();
  fx.git(R, 'update-index', '--add', '--cacheinfo', `120000,${sha},src/shared/alias.ts`);
  fx.git(R, 'checkout', '--', 'src/shared/alias.ts');
}
{
  reset(R);
  link();
  fx.commitAll(R, 'link');
  fx.git(R, 'tag', '-f', 'target');
  apply(R, { [STATE]: touched(STATE) });
  fx.commitAll(R, 'change');
  eq('UI-AFF-46 a symbolic link to a script is a full run', full(STATE, 'symbolic link (src/shared/alias.ts)'), ask().stdout);
  reset(R);
  fx.git(R, 'tag', '-f', 'target');
  link();
  fx.commitAll(R, 'change');
  eq('UI-AFF-46 an added link is named a link, not an unknown entry', full('src/shared/alias.ts', 'symbolic link (src/shared/alias.ts)'), ask().stdout);
}

expect('UI-AFF-44 UI-AFF-46 a stories file the script cannot walk that imports the file is a full run', full(STATE, `unreadable stories file (${HOME}/home.stories.mdx)`), STATE,
  { [`${HOME}/home.stories.mdx`]: "import { homeState } from './home.state';\n" });
expect('UI-AFF-44 a module that Storybook loads is a full run', full(STATE, 'loaded by Storybook (.storybook/preview.ts)'), STATE,
  { '.storybook/preview.ts': "import { homeState } from '../src/features/profile/screens/home/home.state';\nexport default { homeState };\n" });
expect('UI-AFF-44 also when a component reaches the file', full(CARD_MODEL, 'loaded by Storybook (.storybook/preview.ts)'), CARD_MODEL,
  { '.storybook/preview.ts': "import { cardModel } from '../src/shared/card-model';\n" });
expect('UI-AFF-43 a file a tool may load by name is an unknown entry', full(STATE, 'unknown entry (src/shared/worker.ts)'), STATE,
  { 'src/shared/worker.ts': "import '../features/profile/screens/home/home.state';\n", [HOME_PAGE]: component('', 'HomePage') });
expect('UI-AFF-46 a module nothing gives anything for is a full run', full('src/shared/a.ts', 'no component imports it (src)'), 'src/shared/a.ts',
  { 'src/shared/a.ts': "import './b';\n", 'src/shared/b.ts': "import './a';\n" });

// ---- the dead module (UI-AFF-45, UI-WEB-627) -----------------------------------------------------------------
const DEAD = `${PROFILE}/old/unused.ts`;
const deadSetup = { [DEAD]: 'export const unused = 1;\n' };
const r = expect('UI-AFF-45 a module nobody imports selects nothing', 'none\n', DEAD, deadSetup);
eq('UI-AFF-45 and the log names it', `ui-affected: nothing renders ${DEAD}\n`, r.stderr);
expect('UI-AFF-45 a file that a JSON file names is not dead', full(DEAD, `unknown entry (${DEAD})`), DEAD, { ...deadSetup, 'tool.json': { run: `${PROFILE}/old/unused.ts` } });
expect('UI-AFF-45 a name beside it in a JSON file keeps it too', full(DEAD, `unknown entry (${DEAD})`), DEAD, { ...deadSetup, [`${PROFILE}/old/pkg.json`]: { main: './unused' } });
expect('UI-AFF-45 a script outside the UI roots that names it keeps it', full(DEAD, `unknown entry (${DEAD})`), DEAD, { ...deadSetup, 'scripts/go.js': "run('old/unused');\n" });
expect('UI-AFF-45 outside features and ui nothing is dead', full('src/shared/old.ts', 'unknown entry (src/shared/old.ts)'), 'src/shared/old.ts', { 'src/shared/old.ts': 'export const o = 1;\n' });
{
  variant(deadSetup, { [DEAD]: 'export const unused = 2;\n' });
  for (const [label, script] of [['web', WEB], ['React Native', RN]]) {
    const s = run(script, ['--root', R, 'select', '--target', 'target']);
    eq(`UI-WEB-627 the ${label} select writes the line after the verdict`, `ui-affected: none\nui-affected: nothing renders ${DEAD}\n`, s.stderr);
    eq(`UI-WEB-627 UI-WEB-628 the ${label} select keeps standard output`, `ui-${label === 'web' ? 'web' : 'rn'}-screenshots: skipped (no affected element)\n`, s.stdout);
  }
}

// ---- entries (UI-AFF-43) -------------------------------------------------------------------------------------
const noHtml = { 'index.html': null };
for (const [label, setup] of [
  ['the browser option of an angular.json', { ...noHtml, 'angular.json': { projects: { app: { architect: { build: { options: { browser: 'src/main.ts' } } } } } } }],
  ['the main option of a project.json', { ...noHtml, 'project.json': { targets: { build: { options: { main: 'src/main.ts' } } } } }],
  ['the main of the package.json', { ...noHtml, 'package.json': { ...files()['package.json'], main: './src/main.ts' } }],
  ['index.ts in the application root', { ...noHtml, 'index.ts': "import './src/main';\n" }],
]) expect(`UI-AFF-43 ${label} is an entry`, EVERY_OUT, CTX, setup);
expect('UI-AFF-43 without any of them it is unknown', full(CTX, 'unknown entry (src/main.ts)'), CTX, noHtml);

// ---- variants and other ways (UI-AFF-38) -----------------------------------------------------------------------
expect('UI-AFF-38 a platform variant is reached by what reaches its name', screens(HOME), `${HOME}/fit.ios.ts`, {
  [`${HOME}/fit.ios.ts`]: 'export const fit = 1;\n', [`${HOME}/fit.android.ts`]: 'export const fit = 2;\n',
  [HOME_PAGE]: `${files()[HOME_PAGE]}import { fit } from './fit';\n`,
});
expect('UI-AFF-38 a string naming a script from its folder is an import', screens(HOME), `${HOME}/named.ts`, {
  [`${HOME}/named.ts`]: 'export const n = 1;\n', [HOME_PAGE]: `${files()[HOME_PAGE]}export const w = './named';\n`,
});
for (const [label, note] of [['a line comment', '// see `./named`\n'], ['a block comment', "/* see './named' */\n"]]) {
  expect(`UI-AFF-38 a name in ${label} is no string literal, so it is no import`, 'none\n', `${PROFILE}/old/named.ts`, {
    [`${PROFILE}/old/named.ts`]: 'export const n = 1;\n', [`${PROFILE}/old/about.ts`]: `${note}export const a = 1;\n`,
  });
}
expect('UI-AFF-38 React: lazy() and an Outlet-free route file select the page that is loaded', screens(LIST), `${LIST}/list.state.ts`, {
  [`${LIST}/list.state.ts`]: 'export const l = 1;\n',
  [`${LIST}/list.page.ts`]: `import { l } from './list.state';\n${files()[`${LIST}/list.page.ts`]}`,
  'src/app/react.tsx': "import { lazy } from 'react';\nimport { Route } from 'react-router';\nconst Page = lazy(() => import('../features/shop/screens/list/list.page'));\nexport const R = <Route path=\"/\" element={<Page />} />;\n",
});

// ---- the stories of the walk (UI-AFF-44) -------------------------------------------------------------------------
const STORY = `${PROFILE}/helper/hint.stories.tsx`;
expect('UI-AFF-44 a readable stories file of the walk stands for what it names', screens(ABOUT, HOME), `${PROFILE}/helper/hint.html`, {
  [STORY]: `import { Hint } from './hint';\nexport default { component: Hint };\nexport const A = { parameters: { screen: '${ABOUT}' } };\n`,
});

// ---- an application that is no repository root ------------------------------------------------------
{
  const root = project('app/');
  put(root, '.claude/project-layout.json', { appRoot: 'app' });
  fx.commitAll(root, 'layout');
  const app = path.join(root, 'app');
  const at = (changes, setup) => {
    variant(setup, changes, root);
    const s = run(AFFECTED, ['--root', app, '--target', 'target']);
    return s.status === 0 ? s.stdout : `exit ${s.status}: ${s.stderr}`;
  };
  fx.git(root, 'tag', '-f', 'base');
  eq('UI-AFF-38 an application that is no repository root selects its screen', screens(HOME), at({ [`app/${STATE}`]: touched(STATE) }, {}));
  eq('UI-AFF-50 a script outside the application root that imports the file is no doubt', screens(HOME),
    at({ [`app/${STATE}`]: touched(STATE) }, { 'tool.ts': `import './app/${STATE}';\n` }));
}

// ---- a way ends where the application mounts what it passed (UI-AFF-51) -----------------------------------------
const MOUNT = {
  '.storybook/support/app.ts': "import { routes } from '../../src/app/app.routes';\nexport const mount = () => routes;\n",
  [`${LIST}/list.stories.ts`]: "import { mount } from '../../../../../.storybook/support/app';\nimport { ListPage } from './list.page';\nexport default { component: ListPage, render: () => mount() };\n",
  [`${ABOUT}/about.stories.ts`]: "import { mount } from '../../../../../.storybook/support/app';\nexport default { render: () => mount() };\n",
};
expect('UI-AFF-51 the state of a screen stops at the route table, so a story that mounts the application adds no screen', screens(HOME), STATE, MOUNT);
expect('UI-AFF-51 a model behind a feature barrel stops there too', screens(HOME), MODEL, MOUNT);
expect('UI-AFF-51 from a barrel that gives only the passed screen no plain module is climbed to', screens(HOME), STATE, {
  ...MOUNT,
  '.storybook/support/harness.ts': "import { HomePage } from '../../src/features/profile';\nexport const h = [HomePage];\n",
  [`${ABOUT}/about.stories.ts`]: "import { h } from '../../../../../.storybook/support/harness';\nexport default { render: () => h };\n",
});
expect('UI-AFF-51 the route table that loads a screen directly ends the way too', screens(LIST), `${LIST}/list.state.ts`, {
  '.storybook/support/app.ts': MOUNT['.storybook/support/app.ts'], [`${ABOUT}/about.stories.ts`]: MOUNT[`${ABOUT}/about.stories.ts`],
  [`${LIST}/list.state.ts`]: 'export const l = 1;\n',
  [`${LIST}/list.page.ts`]: `import { l } from './list.state';\n${files()[`${LIST}/list.page.ts`]}`,
});
// a preview that loads the route table: only a way that does not end there meets it
const PREVIEW = { '.storybook/preview.ts': "import { routes } from '../src/app/app.routes';\nexport default { routes };\n" };
expect('UI-AFF-51 the way of a screen never reaches what only loads the route table', screens(HOME), STATE, PREVIEW);
expect('UI-AFF-51 a route table that imports the screen itself ends the way', screens(ABOUT), `${ABOUT}/about.state.ts`, {
  ...PREVIEW,
  [`${ABOUT}/about.state.ts`]: 'export const a = 1;\n',
  [`${ABOUT}/about.page.ts`]: `import { a } from './about.state';\n${files()[`${ABOUT}/about.page.ts`]}`,
  'src/app/app.routes.ts': `import { AboutPage } from '../features/profile/screens/about/about.page';\n${files()['src/app/app.routes.ts']}export const eager = AboutPage;\n`,
});
expect('UI-AFF-51 UI-WEB-630 past a wrapping screen it does', full(STATE, 'loaded by Storybook (.storybook/preview.ts)'), STATE, { ...PREVIEW, ...OUTLET });
expect('UI-AFF-51 a component that imports a screen is still climbed through', screens(ABOUT, HOME), STATE, {
  [`${ABOUT}/about.page.ts`]: component("import { HomePage } from '../..';\n", 'AboutPage'),
});
expect('UI-AFF-51 a screen that imports another screen is climbed through', screens(ABOUT, HOME), STATE, {
  [`${ABOUT}/about.page.ts`]: component("import { HomePage } from '../home/home.page';\n", 'AboutPage'),
});
expect('UI-AFF-51 past a wrapping screen the way goes on to the root', EVERY_OUT, STATE, { ...OUTLET });

// ---- an application-wide barrel (UI-AFF-52) ----------------------------------------------------------------------
const APP_BARREL = 'src/app/index.ts';
const appBarrel = (text, config) => ({ [APP_BARREL]: text, 'src/app/app.config.ts': config });
const ABOUT_LINE = "export * from '../features/profile/screens/about/about.page';\n";
expect('UI-AFF-52 a root that takes a provider from the barrel changes every screen', EVERY_OUT, APP_BARREL,
  appBarrel(`export * from '../shared/context';\n${ABOUT_LINE}`, "import { provideContext } from './index';\nexport const config = { providers: [provideContext] };\n"));
expect('UI-AFF-52 a root that takes every name takes the provider too', EVERY_OUT, APP_BARREL,
  appBarrel(`export * from '../shared/context';\n${ABOUT_LINE}`, "import * as all from './index';\nexport const config = all;\n"));
expect('UI-AFF-52 a root that takes only the screen is narrowed to it', screens(ABOUT), APP_BARREL,
  appBarrel(`export * from '../shared/context';\n${ABOUT_LINE}`, "import { AboutPage } from './index';\nexport const config = AboutPage;\n"));
expect('UI-AFF-52 names that lead through a nested barrel to a route file are narrowed', screens(LIST), APP_BARREL,
  appBarrel("export * from '../features/shop';\n", "import { SHOP_ROUTES } from './index';\nexport const config = SHOP_ROUTES;\n"));

// ---- quiet forms (UI-AFF-41, UI-AFF-53) ---------------------------------------------------------------------------
const reg = { 'src/shared/reg.ts': 'window.x = 1;\n' };
expect('UI-AFF-41 a side-effect import behind another import needs no semicolon to be seen', EVERY_OUT, MODEL,
  { ...reg, [MODEL]: "import { emptyId } from './ids'\nimport '../../shared/reg'\nexport const emptyProfile = { id: emptyId }\n", [`${PROFILE}/ids.ts`]: 'export const emptyId = 1;\n' });
expect('UI-AFF-53 a stylesheet import and a literal set on a declared name stay quiet', screens(HOME), MODEL, {
  [MODEL]: `import './model.css'\nimport './model.scss';\n${files()[MODEL]}export function Tag() {}\nTag.displayName = 'Tag'\nTag.order = 2;\n`,
  [`${PROFILE}/model.css`]: 'a {}\n', [`${PROFILE}/model.scss`]: 'a {}\n',
});
for (const [label, line] of [['a value that is no literal', 'emptyProfile.made = make();'], ['a name the file does not declare', "window.name = 'x';"], ['a deeper member', "emptyProfile.a.b = 'x';"]]) {
  expect(`UI-AFF-53 ${label} is not quiet`, EVERY_OUT, MODEL, { [MODEL]: `${files()[MODEL]}${line}\n` });
}

// ---- pages no walk reads (UI-AFF-46) ------------------------------------------------------------------------------
const FAQ = `${PROFILE}/faq/data.ts`;
const faq = (page, text) => ({ [FAQ]: 'export const faq = 1;\n', [HOME_PAGE]: `import Content from './${page}';\n${files()[HOME_PAGE]}`, [`${HOME}/${page}`]: text });
const IMPORT_FAQ = "import { faq } from '../../faq/data';\n";
expect('UI-AFF-46 a content page a script imports that imports the file is a doubt, not a dead module',
  full(FAQ, `unreadable importer (${HOME}/content.mdx)`), FAQ, faq('content.mdx', IMPORT_FAQ));
for (const ext of ['vue', 'svelte', 'astro']) {
  expect(`UI-AFF-46 a .${ext} file that imports the file is a doubt`, full(FAQ, `unreadable importer (src/shared/x.${ext})`), FAQ,
    { [FAQ]: 'export const faq = 1;\n', [`src/shared/x.${ext}`]: `<script>import { faq } from '../features/profile/faq/data';</script>\n` });
}
expect('UI-AFF-46 a documentation page that imports a stories file is no doubt', screens(HOME), STATE, {
  [`${HOME}/home.stories.ts`]: "import './home.state';\nexport default {};\n",
  'src/app/docs.mdx': "import * as S from '../features/profile/screens/home/home.stories';\n",
});

// ---- what a template load names (UI-WEB-629) ---------------------------------------------------------------------
const LOADER = `${PROFILE}/i18n.ts`;
const words = (load) => ({ [LOADER]: `export const words = (lang) => ${load};\n`, [`${PROFILE}/locales/en.ts`]: 'export default 1;\n', [`${PROFILE}/locales/en.json`]: '{}\n',
  [HOME_PAGE]: `import { words } from '../../i18n';\n${files()[HOME_PAGE]}` });
expect('UI-WEB-629 a template load is no doubt', screens(HOME), STATE, words('import(`./locales/${lang}.json`)'));
expect('UI-WEB-629 a template load imports the files of its folder', screens(HOME), `${PROFILE}/locales/en.ts`, words('import(`./locales/${lang}`)'));
expect('UI-WEB-629 and those of its fixed end alone', 'none\n', `${PROFILE}/locales/en.ts`, words('import(`./locales/${lang}.json`)'));
expect('UI-WEB-629 a mapped alias names a folder too', screens(HOME), `${PROFILE}/locales/en.ts`, { ...words('require(`@loc/${lang}`)'), 'tsconfig.json': { compilerOptions: { baseUrl: '.', paths: { '@loc/*': [`${PROFILE}/locales/*`] } } } });
expect('UI-WEB-629 UI-AFF-46 a template with no folder part is a doubt', full(STATE, `unfollowed load (${LOADER}: import() with a non-literal argument)`), STATE, words('import(`./${lang}`)'));

// ---- the scripts of the graph (UI-AFF-50, UI-AFF-38) ---------------------------------------------------------------
const TOOL = "export const load = (x) => import(x);\nimport '../nowhere';\n";
for (const at of ['tools/make.mjs', 'e2e/run.ts', 'vite.config.ts', '.claude/tooling/x.cjs', 'src/shared/make.spec.ts']) {
  expect(`UI-AFF-50 UI-AFF-38 ${at} brings no doubt`, screens(HOME), STATE, { [at]: TOOL });
}
for (const at of ['src/shared/make.ts', 'app/make.ts', 'pages/make.ts', 'App.tsx']) {
  expect(`UI-AFF-50 ${at} is part of the graph`, full(STATE, `unfollowed load (${at}: import() with a non-literal argument)`), STATE, { [at]: 'export const load = (x) => import(x);\n' });
}
expect('UI-AFF-50 a script that the graph imports belongs to it', full(STATE, 'unfollowed load (tools/make.ts: import() with a non-literal argument)'), STATE,
  { 'tools/make.ts': 'export const load = (x) => import(x);\n', 'src/shared/uses.ts': "import '../../tools/make';\n" });
expect('UI-AFF-50 a UI root that is the application root takes every script', full(STATE, 'unfollowed load (tools/make.ts: import() with a non-literal argument)'), STATE,
  { 'tools/make.ts': 'export const load = (x) => import(x);\n', '.claude/ui-affected.json': { tokens: ['design/tokens'], roots: ['.'] } });

// ---- a readable stories file gives only what it names (UI-AFF-44) ------------------------------------------------
expect('UI-AFF-44 a readable stories file adds none of the components it imports', screens(ABOUT, HOME), STATE, {
  [`${HOME}/home.stories.tsx`]: `import { Card } from '../../../../card/card';\nimport './home.state';\nexport default { component: Card };\nexport const A = { parameters: { screen: '${ABOUT}' } };\n`,
});
expect('UI-AFF-45 an index file that a JSON file names by its folder is not dead', full(`${PROFILE}/old/index.ts`, `unknown entry (${PROFILE}/old/index.ts)`), `${PROFILE}/old/index.ts`,
  { [`${PROFILE}/old/index.ts`]: 'export const o = 1;\n', 'tool.json': { use: 'profile/old' } });

// ---- a file that only test files import (UI-AFF-55) -----------------------------------------------------------
const HELP = 'src/testing/help.ts';
const onlyTests = (at, extra = {}) => ({ [at]: `import '${path.posix.relative(path.posix.dirname(at), STATE).replace(/\.ts$/, '')}';\n`, 'src/shared/a.spec.ts': `import '${path.posix.relative('src/shared', at).replace(/\.tsx?$/, '')}';\n`, ...extra });
expect('UI-AFF-55 UI-AFF-43 a helper that only tests import is no unknown entry', screens(HOME), STATE, onlyTests(HELP));
expect('UI-AFF-55 a plain script below src/app may be such a helper too', screens(HOME), STATE, onlyTests('src/app/help.ts'));
expect('UI-AFF-55 a helper that no test imports is an unknown entry', full(STATE, `unknown entry (${HELP})`), STATE, { [HELP]: onlyTests(HELP)[HELP] });
for (const [label, extra] of [
  ['a JSON file', { 'tool.json': { run: 'testing/help' } }],
  ['an HTML file', { 'public/x.html': '<script src="/testing/help.ts"></script>\n' }],
  ['a script that is no test file', { 'src/shared/names.ts': "export const at = './testing/help';\n" }],
]) expect(`UI-AFF-55 a string of ${label} that names the helper keeps it an unknown entry`, full(STATE, `unknown entry (${HELP})`), STATE, onlyTests(HELP, extra));
for (const at of ['app/help.ts', 'pages/help.ts', 'src/pages/help.ts', 'src/app/help.tsx']) {
  expect(`UI-AFF-55 ${at} may be loaded by its place and stays an unknown entry`, full(STATE, `unknown entry (${at})`), STATE, onlyTests(at));
}
// a name in a sure comment, one that starts its line with no doubt before it, is no string, in quotes or not; a string beside it is one
for (const [label, note] of [
  ['a quoted name in a line comment', "// see './testing/help'"],
  ['a backticked name in a block comment', '/* the helper `testing/help.ts` */'],
  ['a quoted name on a line of a doc comment', '/**\n * set up by "src/testing/help"\n */'],
]) expect(`UI-AFF-55 ${label} that starts its line in a script keeps the helper no unknown entry`, screens(HOME), STATE, onlyTests(HELP, { 'src/shared/names.ts': `${note}\nexport const at = 1;\n` }));
expect('UI-AFF-55 a string behind a comment with an apostrophe still names the helper', full(STATE, `unknown entry (${HELP})`), STATE,
  onlyTests(HELP, { 'src/shared/names.ts': "/* it's here */ export const at = './testing/help'; // not './other/x'\n" }));
expect('UI-AFF-55 and so does a string of one script when another names it in a comment only', full(STATE, `unknown entry (${HELP})`), STATE,
  onlyTests(HELP, { 'src/shared/a-note.ts': "// './testing/help'\n", 'src/shared/names.ts': "export const at = './testing/help';\n" }));
expect('UI-AFF-45 a name in a comment of a script outside the UI roots keeps a module dead', 'none\n', `${PROFILE}/old/unused.ts`,
  { [`${PROFILE}/old/unused.ts`]: 'export const u = 1;\n', 'tools/note.ts': "// was '../src/features/profile/old/unused'\n" });
expect('UI-AFF-45 a string of the same script keeps it alive', full(`${PROFILE}/old/unused.ts`, `unknown entry (${PROFILE}/old/unused.ts)`), `${PROFILE}/old/unused.ts`,
  { [`${PROFILE}/old/unused.ts`]: 'export const u = 1;\n', 'tools/note.ts': "export const was = '../src/features/profile/old/unused';\n" });
const gone = expect('UI-AFF-55 UI-AFF-45 a module that only a test imports is dead wherever it lies', 'none\n', 'src/shared/old.ts',
  { 'src/shared/old.ts': 'export const o = 1;\n', 'src/shared/a.spec.ts': "import './old';\n" });
eq('UI-AFF-55 and the log names it', 'ui-affected: nothing renders src/shared/old.ts\n', gone.stderr);
expect('UI-AFF-55 UI-AFF-45 so is a module whose only way ends at such a helper', 'none\n', `${PROFILE}/old/x.ts`,
  { [`${PROFILE}/old/x.ts`]: 'export const x = 1;\n', [HELP]: "import '../features/profile/old/x';\n", 'src/shared/a.spec.ts': "import '../testing/help';\n" });

// ---- a name counts as standing in a comment only when that is certain (UI-AFF-55, UI-AFF-45) ----------------------
const DOC = '/** more */\nexport const tail = 1;\n';
const AT = "export const at = './testing/help';\n";
const OLD = `${PROFILE}/old/unused`;
for (const [label, before, after] of [
  ['JSX text with `/**`, a doc comment below', 'export const C = () => <code>src/**</code>;\n', DOC],
  ['JSX text with `//` on the line of the string', 'export const C = () => <p>see http://host</p>; ', ''],
  ['a regular expression with `/*` after `)`, a doc comment below', 'export function f(s) { if (s) /\\/*/.test(s); }\n', DOC],
]) {
  expect(`UI-AFF-55 a string behind ${label} still names the helper`, full(STATE, `unknown entry (${HELP})`), STATE,
    onlyTests(HELP, { 'src/shared/names.tsx': `${before}${AT}${after}` }));
  expect(`UI-AFF-45 a string behind ${label} keeps a module alive`, full(`${OLD}.ts`, `unknown entry (${OLD}.ts)`), `${OLD}.ts`,
    { [`${OLD}.ts`]: 'export const u = 1;\n', 'tools/note.tsx': `${before}export const was = '../src/features/profile/old/unused';\n${after}` });
}
// and every other comment counts as a string: one behind code, and one that starts its line after a doubtful place
for (const [label, at, text] of [
  ['a trailing comment', 'src/shared/names.ts', "export const at = 1; // './testing/help'\n"],
  ['a comment that starts its line behind JSX text', 'src/shared/names.tsx', "export const C = () => <p>a</p>;\n// './testing/help'\n"],
  ['a comment that starts its line behind a regular expression', 'src/shared/names.ts', "export function f(s) { if (s) /\\/*/.test(s); }\n// './testing/help'\n"],
]) expect(`UI-AFF-55 ${label} that names the helper counts as a string`, full(STATE, `unknown entry (${HELP})`), STATE, onlyTests(HELP, { [at]: text }));
expect('UI-AFF-43 a trailing comment that names a module rules no unknown entry out', full(STATE, 'unknown entry (src/shared/lone.ts)'), STATE, {
  'src/shared/lone.ts': "import '../features/profile/screens/home/home.state';\n",
  'src/shared/context.ts': `${files()['src/shared/context.ts']}export const m = 1; // './lone'\n`,
});

// the component mark of a screen that a route file loads is read past a regular expression that looks like the start of a comment
expect('UI-AFF-42 a screen is not lost from a route file when a `/*` in a regular expression stands before its mark', screens(LIST), ROUTES, {
  [`${LIST}/list.page.ts`]: "import { Component } from '@angular/core';\ndeclare const s: string;\nif (s) /\\/*/.test(s);\n@Component({ selector: 'x-listpage', template: '' })\nexport class ListPage {}\n" + DOC,
});

// generated: every construct that can pass for a comment or hide one, alone and in pairs, before a real string
const { blankSureComments } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screen-walk.cjs'));
const REAL = "'./testing/help'";
const bodies = ['\\/*', '`', "'", '"', '[/*]', '\\/\\/', '\\/*$', '[`]'];
const positions = [(r) => `const a = ${r};`, (r) => `f(${r});`, (r) => `f(1, ${r});`, (r) => `const o = { k: ${r} };`, (r) => `const l = [${r}];`,
  (r) => `if (!${r}.test(s)) g();`, (r) => `const b = s && ${r}.test(s);`, (r) => `const c = s ? ${r} : null;`, (r) => `function h() { return ${r}; }`,
  (r) => `if (s) ${r}.test(s);`, (r) => `x[0]\n${r}.test(s);`, (r) => `{ } ${r}.test(s);`, (r) => `${r}.test(s);`, (r) => `s.replace(${r}g, '');`];
const scripts = [];
for (const body of bodies) for (const at of positions) scripts.push(at(`/${body}/`));
const others = [
  'const u = "http://host/x";', "const u = 'a/*b';", 'const u = `http://host/*`;', 'const u = url + "//" + host;',
  'const t = `a ${`b`} c`;', 'const t = `a ${x ? `//` : `/*`} c`;', 'const t = `a ${f(`${g("`")}`)} c`;', 'const t = `a ${`\n// b\n`} c`;',
  'const t = `\n// ./testing/help\n/* b */\n`;', 'const t = `\n\\` ${y}\n// b\n`;', "const s = 'a\\\n// b';",
  'const d = a / b; /* c */', 'const d = a /* c */ / b;', 'const d = a / 2 // half', 'const d = a++ / 2; const e = `/*`;',
  'x(); /* a block\n `\n */', '/* c */ const t = `\n// b\n`;', '/**\n * a `\n */ const t = `\n// b\n`;',
  'const C = () => <p>a // b</p>;', 'const C = () => <p>a /* b</p>;', 'const C = () => <p><!-- b</p>;', 'const C = () => <p>http://host</p>;',
  'const C = () => <p>\n// b\n/* c\n</p>;', "const C = () => <p title={`x`}>it`s</p>;", 'const C = () => <></>;', 'const C = () => <input />;',
];
const all = [...scripts, ...others];
// JSX stands only in a .tsx file; every other construct in a .ts file too
const filesOf = (before) => (/<[A-Za-z>]/.test(before) ? ['x.tsx', 'x.js'] : ['x.tsx', 'x.js', 'x.ts']);
let tried = 0;
const swallowed = [];
const check1 = (before) => {
  for (const file of filesOf(before)) {
    for (const source of [`${before}\nat(${REAL});\n/** more */\n`, `${before} at(${REAL});\n// end\n`, `${before}\n// see x\nat(${REAL}); /* c */\n`, `${before}\n/**\n * doc\n */\nat(${REAL});\n`]) {
      tried += 1;
      if (!blankSureComments(file, source).includes(`at(${REAL})`)) swallowed.push(`${file}: ${JSON.stringify(source)}`);
    }
  }
};
for (const one of all) check1(one);
for (const first of all) for (const second of others) check1(`${first}\n${second}`);
eq(`UI-AFF-55 UI-AFF-45 no real string is lost in ${tried} generated scripts`, '', swallowed.slice(0, 5).join('\n'));
eq('UI-AFF-55 a line of a template literal that looks like a comment stays', true, blankSureComments('x.ts', 'const t = `\n// ./testing/help\n`;\n').includes('./testing/help'));
// what is surely a comment is blanked, so that a name in it is no string
for (const [label, file, source] of [
  ['a `//` line', 'x.ts', "// see `testing/help.ts`\nexport const a = 1;\n"],
  ['a `//` line behind code with a template, a URL and a division', 'x.ts', "const u = `http://host`;\nconst v = 'a//b';\nconst d = a / 2;\n// see './testing/help'\n"],
  ['a block comment', 'x.ts', "/* see 'testing/help' */\n"],
  ['a line of a doc comment', 'x.ts', "/**\n * set up by `testing/help`\n */\n"],
  ['a `//` line behind a generic type', 'x.ts', "const m = new Map<string, number>();\n// see './testing/help'\n"],
  ['a `//` line before the first tag of a .tsx file', 'x.tsx', "// see './testing/help'\nexport const C = () => <p>a</p>;\n"],
  ['a `//` line behind a template of several lines', 'x.ts', "const t = `\n<a></a>\n`;\n// see './testing/help'\n"],
  ['a `//` line with CRLF ends', 'x.ts', "const a = 1;\r\n// see './testing/help'\r\n"],
]) eq(`UI-AFF-55 ${label} is surely a comment`, false, blankSureComments(file, source).includes('testing/help'));

// ---- an unreadable story behind the route table (UI-AFF-54) ----------------------------------------------------
const PATHS = 'src/shared/paths.ts';
const mounted = (from, extra = {}) => ({
  [PATHS]: 'export const paths = 1;\n',
  'src/app/app.routes.ts': `import { paths } from '../shared/paths';\n${files()['src/app/app.routes.ts']}export const at = paths;\n`,
  '.storybook/support/app.ts': `import '${from}';\nexport const mount = 1;\n`,
  [`${LIST}/list.stories.ts`]: "import { mount } from '../../../../../.storybook/support/app';\nimport { Card } from '../../../../card/card';\nexport default { component: Card, render: () => mount };\n",
  ...extra,
});
const WITH_CARD = out('components', CARD, ...EVERY.map((x) => `${x === SHELL ? 'layout' : 'screen'} ${x}`));
expect('UI-AFF-54 a story that mounts the route table seeds no component', EVERY_OUT, PATHS, mounted('../../src/app/app.routes'));
expect('UI-AFF-54 nor one that mounts the application entry', EVERY_OUT, PATHS, mounted('../../src/main', { 'src/main.ts': `${files()['src/main.ts']}import './shared/paths';\n` }));
expect('UI-AFF-54 UI-AFF-44 a story reached without a route file seeds as before', WITH_CARD, PATHS, mounted('../../src/shared/paths'));
expect('UI-AFF-54 one way without a route file is enough', WITH_CARD, PATHS, mounted('../../src/app/app.routes', {
  '.storybook/support/app.ts': "import '../../src/app/app.routes';\nimport '../../src/shared/paths';\nexport const mount = 1;\n",
}));
// the route table is narrowed to the screens it loads, so the layout is not named
expect('UI-AFF-54 the route file itself changed lies above nothing', out('components', CARD, `screen ${ABOUT}`, `screen ${HOME}`, `screen ${LIST}`), 'src/app/app.routes.ts', mounted('../../src/app/app.routes'));
// the story of a screen folder behind a route table names no screen either
const PART = `${SHOP}/part.ts`;
const behind = (helper) => ({
  [PART]: 'export const part = 1;\n',
  [`${SHOP}/other.routes.ts`]: "import { part } from './part';\nexport const R = [{ path: part, component: null }];\n",
  [`${LIST}/list.page.ts`]: `import { part } from '../../part';\n${files()[`${LIST}/list.page.ts`]}`,
  '.storybook/support/other.ts': `import '${helper}';\nexport const mount = 1;\n`,
  [`${ABOUT}/about.stories.ts`]: "import { mount } from '../../../../../.storybook/support/other';\nexport default { render: () => mount };\n",
});
expect('UI-AFF-54 UI-AFF-39 an unreadable story behind a route file names no screen of its folder', screens(LIST), PART, behind('../../src/features/shop/other.routes'));
expect('UI-AFF-54 the same story reached without one names it', screens(ABOUT, LIST), PART, behind('../../src/features/shop/part'));

// ---- a template load of compiled names (UI-AFF-56) -------------------------------------------------------------
const VIEW = `${PROFILE}/views/a.ts`;
const views = (tail, extra = {}) => ({ [VIEW]: 'export default 1;\n', [HOME_PAGE]: `export const view = (n) => import(\`../../views/\${n}${tail}\`);\n${files()[HOME_PAGE]}`, ...extra });
for (const tail of ['.js', '.jsx', '.mjs', '.cjs']) expect(`UI-AFF-56 a fixed end ${tail} reaches the TypeScript source`, screens(HOME), VIEW, views(tail));
expect('UI-AFF-56 so the screen that loads it is not lost beside another importer', screens(ABOUT, HOME), VIEW,
  views('.js', { [`${ABOUT}/about.page.ts`]: `import '../../views/a';\n${files()[`${ABOUT}/about.page.ts`]}` }));
expect('UI-AFF-56 UI-AFF-46 a template that names no file stays a doubt', full(STATE, `unfollowed load (${HOME_PAGE}: import() with a non-literal argument)`), STATE,
  { [HOME_PAGE]: `export const view = (n) => import(\`../../views/\${n}.vue\`);\n${files()[HOME_PAGE]}` });

// ---- a plain module takes more than the page of a screen (UI-AFF-51) ---------------------------------------------
const HOME_INDEX = `${HOME}/index.ts`;
const FORMAT = `${SHOP}/format.ts`;
const PRICE = `${HOME}/price.ts`;
const taking = (use, extra = {}) => ({
  [PRICE]: 'export const price = 1;\nexport function show() { return price; }\n',
  [HOME_INDEX]: "export * from './home.page';\nexport * from './price';\n",
  [HOME_PAGE]: `import { price } from './price';\n${files()[HOME_PAGE]}export const title = price;\n`,
  [FORMAT]: `${use}\nexport const format = 1;\n`,
  [`${LIST}/list.page.ts`]: `import { format } from '../../format';\n${files()[`${LIST}/list.page.ts`]}`,
  ...extra,
});
for (const [label, use] of [
  ['a constant', "import { price } from '../profile/screens/home';"],
  ['a function', "import { show } from '../profile/screens/home';"],
  ['a constant beside the page', "import { HomePage, price } from '../profile/screens/home';"],
  ['a constant of the page file', "import { title } from '../profile/screens/home';"],
  ['every name', "import * as all from '../profile/screens/home';"],
  ['a constant through a .js specifier', "import { price } from '../profile/screens/home/index.js';"],
]) expect(`UI-AFF-51 a plain module that takes ${label} of a screen is climbed through`, screens(HOME, LIST), PRICE, taking(use));
expect('UI-AFF-51 one that takes the page component alone is the accepted limit', screens(HOME), PRICE, taking("import { HomePage } from '../profile/screens/home';"));

// ---- platform variants outside the start folders (UI-WEB-629, UI-AFF-50) ------------------------------------------
const PALETTE = `${PROFILE}/palette.ts`;
expect('UI-WEB-629 UI-AFF-50 a variant in a folder that only imports reach belongs to the graph', screens(ABOUT, HOME), PALETTE, {
  [PALETTE]: 'export const palette = 1;\n',
  'hooks/theme.ts': 'export const theme = 1;\n',
  'hooks/theme.web.ts': "import { palette } from '../src/features/profile/palette';\nexport const theme = palette;\n",
  [HOME_PAGE]: `import { theme } from '../../../../../hooks/theme.js';\n${files()[HOME_PAGE]}`,
  [`${ABOUT}/about.page.ts`]: `import { palette } from '../../palette';\n${files()[`${ABOUT}/about.page.ts`]}`,
});
expect('UI-WEB-629 UI-AFF-42 a route file loads the screens that a variant loads', screens(ABOUT, LIST), ROUTES, {
  [ROUTES]: `${files()[ROUTES]}import './extra';\n`,
  [`${SHOP}/extra.ts`]: 'export const e = 1;\n',
  [`${SHOP}/extra.web.ts`]: "import '../profile/screens/about/about.page';\n",
});

// ---- git settings of the user (UI-AFF-45, UI-AFF-55) --------------------------------------------------------------
const named = { ...deadSetup, 'tool.json': { run: `${PROFILE}/old/unused.ts` } };
for (const setting of [['grep.lineNumber', 'true'], ['grep.column', 'true'], ['color.grep', 'always'], ['color.ui', 'always'], ['grep.patternType', 'fixed'], ['grep.fullName', 'true']]) {
  Object.assign(process.env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: setting[0], GIT_CONFIG_VALUE_0: setting[1] });
  expect(`UI-AFF-45 the names are read whatever ${setting[0]} says`, full(DEAD, `unknown entry (${DEAD})`), DEAD, named);
  for (const k of ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0']) delete process.env[k];
}
// the data file lies in a folder: with glob pathspecs `*` does not cross `/`, without any it matches nothing
for (const variable of ['GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_LITERAL_PATHSPECS', 'GIT_ICASE_PATHSPECS']) {
  process.env[variable] = '1';
  expect(`UI-AFF-45 the names are read whatever ${variable} says`, full(DEAD, `unknown entry (${DEAD})`), DEAD, { ...deadSetup, 'conf/tool.json': named['tool.json'] });
  delete process.env[variable];
}
expect('UI-AFF-45 and when an attribute calls the data file binary', full(DEAD, `unknown entry (${DEAD})`), DEAD, { ...named, '.gitattributes': '*.json binary\n' });
expect('UI-AFF-45 a data file that names the compiled script names the module', full(DEAD, `unknown entry (${DEAD})`), DEAD, { ...deadSetup, 'tool.json': { run: 'old/unused.js' } });

// ---- a comment holds no route, component, entry or test import ---------------------------------------------------
const BADGE = `${SHOP}/badge.ts`;
for (const [label, note] of [['a line comment', '// shown beside every loadChildren route'], ['a block comment', '/* <Route path="x" /> */']]) {
  expect(`UI-AFF-42 UI-AFF-51 route text in ${label} makes no route file`, screens(HOME, LIST), 'src/shared/price.ts', {
    'src/shared/price.ts': 'export const price = 1;\n',
    [`${HOME}/store.ts`]: "import { price } from '../../../../shared/price';\nexport const store = price;\n",
    [HOME_PAGE]: `import { store } from './store';\n${files()[HOME_PAGE]}`,
    [BADGE]: `${note}\nimport { store } from '../profile/screens/home/store.js';\nexport const badge = store;\n`,
    [`${LIST}/list.page.ts`]: `import { badge } from '../../badge';\n${files()[`${LIST}/list.page.ts`]}`,
  });
}
expect('UI-AFF-42 a comment that names @Component( makes no component file of a screen', EVERY_OUT, `${HOME}/conf.ts`, {
  [`${HOME}/conf.ts`]: '// read by the @Component( of the page\nexport const conf = 1;\n',
  'src/app/app.config.ts': `${files()['src/app/app.config.ts']}import '../features/profile/screens/home/conf';\n`,
});
expect('UI-AFF-43 a script of a commented tag is no entry', full(STATE, 'unknown entry (src/shared/worker.ts)'), STATE, {
  'index.html': `${files()['index.html']}<!-- <script src="/src/shared/worker.ts"></script> -->\n`,
  'src/shared/worker.ts': "import '../features/profile/screens/home/home.state';\n", [HOME_PAGE]: component('', 'HomePage'),
});
expect('UI-AFF-55 an import in a comment of a test file is no test import', full(STATE, `unknown entry (${HELP})`), STATE, { [HELP]: onlyTests(HELP)[HELP], 'src/shared/a.spec.ts': "// import '../testing/help';\n" });

finish('ui-screen-walk - what a changed script selects among screens and layouts, barrels, the application entries, the dead modules, the doubts and the select of both layers');
