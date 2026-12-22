// tests/lib/ui-react-composition-cases.cjs — the cases of tests/ui-react-composition.test.sh (facts UI-RCT-2, UI-RCT-3,
// UI-RCT-10 to UI-RCT-15): the composition adapter of stack/react, run through stack/ui's ui-composition.cjs and
// ui-structure.cjs in a scratch `.claude/stack` of stack/ui, stack/ui-web and stack/react. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish, readText } = require('./ui-assert.cjs');
const fx = require('./ui-structure-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');
const reexport = require('./ui-reexport-cases.cjs');

const repo = path.resolve(__dirname, '..', '..');
const { ENT } = fx;
const stack = stackDir(['ui', 'ui-web', 'react']);
const ui = (f) => path.join(stack, 'ui', 'tooling', f);
const composition = require(ui('ui-composition.cjs'));

const importOf = (from, key, name) => `import { ${name || ENT[key].comp} } from '${path.posix.relative(ENT[from].dir, ENT[key].dir)}/${ENT[key].comp}';`;
const component = (name, imports, body) => `${imports.join('\n')}\nexport function ${name}() {\n  return (\n    ${body}\n  );\n}\n`;
const OUTLET = "import { Outlet } from 'react-router';";

// The React project of seven entities that passes every structure check.
const FILES = {
  button: component('Button', [], '<button />'),
  icon: 'export const Icon = null;\n',
  field: component('Field', [importOf('field', 'button')], '<div><Button /></div>'),
  form: component('LoginForm', [importOf('form', 'field'), importOf('form', 'button')], '<div><Field /><Button /></div>'),
  main: component('Main', [importOf('main', 'form'), OUTLET], '<div><header><LoginForm /></header><main><Outlet /></main></div>'),
  home: component('Home', [importOf('home', 'form')], '<main><div><LoginForm /></div></main>'),
  other: component('Other', [importOf('other', 'field')], '<section><Field /></section>'),
};

// A project with the default files; `over` gives, per entity, the text of its component file or a map of files.
function project(over, root) {
  const top = root || tmp('react-project');
  const spec = {};
  for (const [key, e] of Object.entries(ENT)) {
    const own = (over || {})[key] === undefined ? FILES[key] : over[key];
    spec[key] = { files: typeof own === 'string' ? { [`${e.comp}.tsx`]: own } : own };
  }
  fx.build(top, 'rn', spec);
  return top;
}

const recordOf = (root, key) => composition.compose(root).entities.find((x) => x.entity.path === ENT[key].dir).composition;
const names = (list) => list.map((f) => f.name).join(' ');
const uses = (rec) => rec.uses.map((u) => u.path).join(' ');
const structure = (root) => run(ui('ui-structure.cjs'), ['check', '--root', root]);
// The record of a screen whose component is `body` with the given import lines.
const home = (imports, body) => recordOf(project({ home: component('Home', imports, body) }), 'home');

// ---- UI-RCT-2: the manifest, and the resolution of the requirement ---------------------------------------------------------------------------
{
  const manifest = JSON.parse(readText(path.join(repo, 'stack', 'react', 'layer.json')));
  eq('UI-RCT-2 the manifest has requires, compositionAdapter and the localChecks of UI-RCT-53, and no roles key',
    'requires,compositionAdapter,localChecks|["stack/ui-web"]|tooling/ui-react-composition.cjs',
    `${Object.keys(manifest).join(',')}|${JSON.stringify(manifest.requires)}|${manifest.compositionAdapter}`);
  const src = tmp('react-source');
  for (const l of ['react', 'ui-web', 'ui']) put(src, `stack/${l}/layer.json`, readText(path.join(repo, 'stack', l, 'layer.json')));
  const git = (...args) => require('child_process').execFileSync('git', ['-C', src, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { stdio: 'pipe' });
  git('init', '-q'); git('add', '-A'); git('commit', '-q', '-m', 'source');
  const resolve = (layers, current) => run(path.join(repo, 'tooling', 'layer-roles.cjs'),
    ['resolve', '--source', src, '--tag', 'HEAD', '--layers', `core,tooling,${layers}`, ...(current ? ['--current', current] : [])]);
  const r = resolve('stack/react');
  eq('UI-RCT-2 selecting stack/react selects stack/ui-web and stack/ui, one announcement line each',
    'core,tooling,stack/react,stack/ui-web,stack/ui\nauto\tstack/ui-web\tstack/react\nauto\tstack/ui\tstack/ui-web', r.stdout.replace(/\r/g, '').trim());
  const d = resolve('stack/react,stack/ui', 'core,tooling,stack/react,stack/ui-web,stack/ui');
  check('UI-RCT-2 a selection that keeps stack/react and drops stack/ui-web is refused',
    d.status === 1 && /keeps stack\/react/.test(d.stdout + d.stderr) && /drops stack\/ui-web/.test(d.stdout + d.stderr), `${d.status} ${d.stdout}${d.stderr}`);
}

// ---- UI-RCT-3: the topic file and the index ---------------------------------------------------------------------------------------------------
{
  const read = (f) => readText(path.join(repo, 'stack', 'react', f)).replace(/\r/g, '');
  const screens = read('screens.md');
  const section = screens.split('<!-- id: containers -->')[1] || '';
  for (const tag of ['div', 'section', 'main', 'nav', 'header', 'footer', 'aside', 'article', 'ul', 'ol', 'li', 'Fragment', 'Outlet']) {
    check(`UI-RCT-3 screens.md#containers names ${tag}`, section.includes(`\`${tag}\``));
  }
  const rows = read('index.md').split('\n').filter((l) => /^\| (coder|reviewer) \|/.test(l));
  eq('UI-RCT-3 index.md routes coder and reviewer to screens.md#containers, each with a non-empty when', 'coder reviewer',
    rows.filter((l) => /\| screens\.md \| on-demand: when .*screen.*layout; screens\.md#containers \|$/.test(l)).map((l) => l.split(' ')[1]).join(' '));
  const readme = read('README.md');
  check('UI-RCT-3 the README gives the selection, the scope, the refusal of stack/ui-react-native and the adoption',
    ['--layers core,tooling,stack/react', 'Vite', 'React Router', 'stack/ui-react-native', '`.tsx`', 'stack/ui-web` alone', 'tsconfig.json'].every((s) => readme.includes(s)));
}

// ---- Done when: a clean project; UI-RCT-10, UI-RCT-11, UI-RCT-12, UI-RCT-13 -----------------------------------------------------------------------
{
  const root = project();
  const s = structure(root);
  check('UI-RCT-11 a screen and a layout with <Outlet /> in HTML containers give no finding', s.status === 0 && !s.stdout.includes('[ui-structure/'), `${s.status} ${s.stdout}${s.stderr}`);
  eq('UI-RCT-12 the Outlet of the layout is its slot', 1, recordOf(root, 'main').slots.length);
  eq('UI-RCT-13 the uses of the layout', ENT.form.dir, uses(recordOf(root, 'main')));
}
{
  const all = ['div', 'section', 'main', 'nav', 'header', 'footer', 'aside', 'article', 'ul', 'ol', 'li'];
  eq('UI-RCT-11 the containers of the adapter are the eleven elements', all.join(' '), require(path.join(repo, 'stack', 'react', 'tooling', 'ui-react-composition.cjs')).containers.join(' '));
  const body = `<>${all.map((t) => `<${t}></${t}>`).join('')}</>`;
  eq('UI-RCT-11 the eleven elements and <> are nothing', '', names(home([], body).foreign));
  const nothing = [
    ['Fragment from react', ["import { Fragment } from 'react';"], '<Fragment></Fragment>'],
    ['a renamed Fragment from react', ["import { Fragment as Group } from 'react';"], '<Group></Group>'],
    ['React.Fragment with React from react', ["import React from 'react';"], '<React.Fragment></React.Fragment>'],
    ['React.Fragment with a namespace React', ["import * as React from 'react';"], '<React.Fragment></React.Fragment>'],
    ['React.Fragment with React not imported', [], '<React.Fragment></React.Fragment>'],
  ];
  for (const [what, imports, b] of nothing) eq(`UI-RCT-11 ${what} is the fragment`, '', names(home(imports, b).foreign));
  const foreign = [
    ['Fragment from another module', ["import { Fragment } from './x';"], '<Fragment></Fragment>', 'Fragment'],
    ['Fragment not imported', [], '<Fragment></Fragment>', 'Fragment'],
    ['React.Fragment with React from another module', ["import React from './react';"], '<React.Fragment></React.Fragment>', 'React.Fragment'],
    ['an upper-case Div', [], '<Div />', 'Div'],
  ];
  for (const [what, imports, b, name] of foreign) eq(`UI-RCT-11 ${what} is foreign`, name, names(home(imports, b).foreign));
}

// ---- UI-RCT-12: the slot ------------------------------------------------------------------------------------------------------------------------
{
  const slotOf = (imports, body) => { const r = home(imports, body); return `${r.slots.length}|${names(r.foreign)}`; };
  eq('UI-RCT-12 Outlet of react-router is a slot', '1|', slotOf([OUTLET], '<Outlet />'));
  eq('UI-RCT-12 Outlet of react-router-dom is a slot', '1|', slotOf(["import { Outlet } from 'react-router-dom';"], '<Outlet />'));
  eq('UI-RCT-12 a renamed Outlet is a slot', '1|', slotOf(["import { Outlet as Page } from 'react-router-dom';"], '<Page />'));
  eq('UI-RCT-12 an Outlet of another module is no slot', '0|Outlet', slotOf(["import { Outlet } from 'another-router';"], '<Outlet />'));
  eq('UI-RCT-12 an Outlet not imported is no slot', '0|Outlet', slotOf([], '<Outlet />'));
  eq('UI-RCT-12 a member Outlet of a namespace import is foreign', '0|Router.Outlet', slotOf(["import * as Router from 'react-router';"], '<Router.Outlet />'));
  const reexport = project({ home: { 'Home.tsx': component('Home', ["import { Outlet } from './router';"], '<Outlet />'), 'router.ts': "export { Outlet } from 'react-router';\n" } });
  const r = recordOf(reexport, 'home');
  eq('UI-RCT-12 an Outlet re-exported by a project file is no slot', '0|Outlet', `${r.slots.length}|${names(r.foreign)}`);
}

// ---- Done when: the findings; UI-RCT-14 -----------------------------------------------------------------------------------------------------------
{
  const findings = (imports, body) => structure(project({ home: component('Home', [importOf('home', 'form'), ...imports], `<main><LoginForm />${body}</main>`) }));
  const button = findings([], '<button />');
  check('UI-RCT-14 a bare <button> in a screen is a composition finding',
    button.status === 1 && button.stdout.includes('[ui-structure/composition] element button is neither a block nor a layout container'), `${button.status} ${button.stdout}${button.stderr}`);
  const outlet = findings([OUTLET], '<Outlet />');
  check('UI-RCT-12 a screen that holds an Outlet is a finding', outlet.status === 1 && outlet.stdout.includes('[ui-structure/nested-screen] has a slot'), `${outlet.status} ${outlet.stdout}${outlet.stderr}`);
  const other = findings(["import { Outlet } from 'another-router';"], '<Outlet />');
  check('UI-RCT-12 an Outlet not imported from React Router is a finding',
    other.status === 1 && other.stdout.includes('element Outlet is neither a block nor a layout container'), `${other.status} ${other.stdout}${other.stderr}`);

  const imports = ["import { Suspense, createContext } from 'react';", "import { Link } from 'react-router';", "import { button } from './helpers';", "import { Helper } from './helpers';", 'const Ctx = createContext(null);', 'const Local = () => null;', `import { Home as Self } from './Home';`];
  const body = '<div><input /><span /><p /><svg><path /></svg><my-element /><button /><Ctx.Provider></Ctx.Provider><Link /><Suspense></Suspense><Helper /><Local /><Self /></div>';
  const root = project({ home: { 'Home.tsx': component('Home', imports, body), 'helpers.ts': 'export const button = 1; export const Helper = () => null;\n' } });
  eq('UI-RCT-14 HTML, SVG, custom, member, library, helper, local and own elements are foreign',
    'Ctx.Provider Helper Link Local Self Suspense button input my-element p path span svg', names(recordOf(root, 'home').foreign));
}

// ---- UI-RCT-13: uses ------------------------------------------------------------------------------------------------------------------------------
{
  const r = home([importOf('home', 'button', 'Button as button'), importOf('home', 'button', 'Button as Act')], '<div><button /><Act /></div>');
  eq('UI-RCT-13 a lower-case tag is never looked up, a renamed import is a use', `button|${ENT.button.dir}`, `${names(r.foreign)}|${uses(r)}`);
  const aliased = project({ home: component('Home', ["import { LoginForm } from '@ui/blocks/forms/login-form/LoginForm';"], '<LoginForm />') });
  put(aliased, 'tsconfig.json', { extends: './tsconfig.base.json' });
  put(aliased, 'tsconfig.base.json', { compilerOptions: { baseUrl: '.', paths: { '@ui/*': ['src/ui/*'] } } });
  eq('UI-RCT-13 an alias of the tsconfig extends chain is resolved', ENT.form.dir, uses(recordOf(aliased, 'home')));
  put(aliased, 'tsconfig.json', { files: [], references: [{ path: './tsconfig.base.json' }] });
  const ref = recordOf(aliased, 'home');
  eq('UI-RCT-16 an alias of a referenced file alone is not resolved', 'LoginForm|', `${names(ref.foreign)}|${uses(ref)}`);
}

// ---- UI-RCT-12, UI-RCT-13: the import statements as they are written -----------------------------------------------------------------------------
{
  const form = `'${path.posix.relative(ENT.home.dir, ENT.form.dir)}/LoginForm'`;
  const seen = (imports, body) => { const r = home(imports, body); return `${r.slots.length}|${uses(r)}|${names(r.foreign)}`; };
  const slot = `1||`;
  const use = `0|${ENT.form.dir}|`;
  const written = [
    ['UI-RCT-12 a line comment before the name in the list', ["import {\n  // page\n  Outlet,\n} from 'react-router';"], '<Outlet />', slot],
    ['UI-RCT-12 a block comment before the name in the list', ["import { /* x */ Outlet } from 'react-router';"], '<Outlet />', slot],
    ['UI-RCT-12 comments between every part of a renaming import', ["import /* a */ { Outlet /* b */ as /* c */ Page // d\n} /* e */ from /* f */ 'react-router';"], '<Page />', slot],
    ['UI-RCT-12 a second import on the same line', ["import x from 'x'; import { Outlet } from 'react-router';"], '<Outlet />', slot],
    ['UI-RCT-13 a line comment before the name of a block', [`import {\n  // form\n  LoginForm,\n} from ${form};`], '<LoginForm />', use],
    ['UI-RCT-13 a block comment before the name of a block', [`import { /* x */ LoginForm } from ${form};`], '<LoginForm />', use],
    ['UI-RCT-13 a second import on the same line', [`import x from 'x'; import y from 'y'; import { LoginForm } from ${form};`], '<LoginForm />', use],
    ['UI-RCT-12 an import in a block comment gives no binding', ["/*\nimport { Outlet } from 'react-router';\n*/"], '<Outlet />', '0||Outlet'],
    ['UI-RCT-12 an import in a template literal gives no binding', ["const doc = `\nimport { Outlet } from 'react-router';\n`;"], '<Outlet />', '0||Outlet'],
    ['UI-RCT-12 an import in the text of an element gives no binding', [], '<div><Outlet />\nimport { Outlet } from \'react-router\';\n</div>', '0||Outlet'],
    ['UI-RCT-13 a commented-out import does not replace the real one', [`import { LoginForm } from ${form};`, "/*\nimport { LoginForm } from './old';\n*/"], '<LoginForm />', use],
  ];
  for (const [what, imports, body, want] of written) eq(what, want, seen(imports, body));
  // what reads as before: a line comment, a string, types and a side effect give no binding
  for (const [what, line] of [['a line comment', "// import { Outlet } from 'react-router';"], ['a string', "const s = \"a; import { Outlet } from 'react-router';\";"],
    ['import type', "import type { Outlet } from 'react-router';"], ['a type name', "import { type Outlet } from 'react-router';"]]) {
    eq(`UI-RCT-12 ${what} gives no binding`, '0||Outlet', seen([line], '<Outlet />'));
  }
  eq('UI-RCT-13 an import after a side effect import and a dynamic one is read', use, seen(["import './x.css'\nconst lazy = () => import('./y');\nimport { LoginForm } from " + `${form}`], '<LoginForm />'));
}

// ---- UI-RCT-13: re-exports and tags as they are written ---------------------------------------------------------------------------------------------
{
  const form = '../ui/blocks/forms/login-form/LoginForm';
  const screen = component('Home', ["import { LoginForm } from '../../../../shared';"], '<main><LoginForm /></main>');
  for (const c of reexport.cases(form)) {
    const root = project({ home: screen });
    put(root, 'src/shared/index.ts', c.barrel);
    for (const [name, text] of Object.entries(c.extra)) put(root, `${ENT.form.dir}/${name}`, text);
    const r = recordOf(root, 'home');
    eq(`UI-RCT-13 ${c.what}`, c.reached ? `${ENT.form.dir}|` : '|LoginForm', `${uses(r)}|${names(r.foreign)}`);
  }
  const r = recordOf(project({ home: `${importOf('home', 'form')}\n${reexport.taggedScreen('div')}` }), 'home');
  eq('UI-RCT-13 comments in a type constraint and in a closing tag leave the file readable', `0|${ENT.form.dir}|`, `${r.unreadable.length}|${uses(r)}|${names(r.foreign)}`);
}

// ---- UI-RCT-13, UI-SCK-36: a tag name is a JavaScript identifier, whatever its letters ----------------------------------------------------------
for (const c of reexport.letterTags) {
  const from = "'../ui/blocks/forms/login-form/LoginForm'".replace('../', '../../../../');
  const imports = c.local === null ? [] : [`import { LoginForm as ${c.local} } from ${from};`];
  const r = recordOf(project({ home: component('Home', imports, `<main>${c.body}</main>`) }), 'home');
  eq(`UI-RCT-13 UI-SCK-36 ${c.what}`, `0|${c.used ? ENT.form.dir : ''}|${c.foreign}`, `${r.unreadable.length}|${uses(r)}|${names(r.foreign)}`);
}

// ---- UI-RCT-10: the files read ----------------------------------------------------------------------------------------------------------------------
{
  const bad = '<button />;\n';
  const root = project({ home: {
    'Home.tsx': FILES.home, 'Home.test.tsx': `export const t = ${bad}`, 'Home.spec.tsx': `export const t = ${bad}`,
    'Home.stories.tsx': `export const t = ${bad}`, 'design/sample.tsx': `export const t = ${bad}`, 'Extra.jsx': 'export const X = () => <p />;\n', 'broken/Broken.tsx': '/* open\n',
  } });
  const r = recordOf(root, 'home');
  eq('UI-RCT-10 .jsx is read, tests, stories and design/ are not', 'p', names(r.foreign));
  eq('UI-RCT-10 a scan that cannot end is unreadable', `${ENT.home.dir}/broken/Broken.tsx:1 unterminated comment`, r.unreadable.map((u) => `${u.file}:${u.line} ${u.reason}`).join());
  const support = 'src/ui/blocks/forms/_support';
  put(root, `${support}/Row.tsx`, 'export const Row = () => <span />;\n');
  eq('UI-RCT-10 a component below _support/ is read', 'span', composition.compose(root).support.map((x) => names(x.composition.foreign)).join());
}

// ---- UI-RCT-15: the application in appRoot ----------------------------------------------------------------------------------------------------------
{
  const over = { home: component('Home', ["import { LoginForm } from '@ui/blocks/forms/login-form/LoginForm';"], '<main><LoginForm /><button /></main>') };
  const tsconfig = { compilerOptions: { baseUrl: '.', paths: { '@ui/*': ['src/ui/*'] } } };
  const atRoot = project(over);
  put(atRoot, 'tsconfig.json', tsconfig);
  const top = tmp('react-approot');
  put(top, '.claude/project-layout.json', { appRoot: 'app' });
  const app = path.join(top, 'app');
  project(over, app);
  put(app, 'tsconfig.json', tsconfig);
  const a = structure(atRoot);
  const b = structure(top);
  eq('UI-RCT-15 equal findings in the root and in appRoot', `${a.status}|${a.stdout}`, `${b.status}|${b.stdout}`);
  check('UI-RCT-15 the findings are the button alone, the aliased block resolved', a.status === 1 && a.stdout.includes('element button') && !a.stdout.includes('element LoginForm'), `${a.stdout}${a.stderr}`);
  const appRootDir = require(ui('ui-root.cjs')).appRootOf(top);
  eq('UI-RCT-15 equal composition records', JSON.stringify(composition.compose(atRoot).entities.map((x) => x.composition)), JSON.stringify(composition.compose(appRootDir).entities.map((x) => x.composition)));
}

// ---- UI-SCK-37: stack/react beside stack/ui-react-native -------------------------------------------------------------------------------------------
{
  const both = stackDir(['ui', 'ui-web', 'react', 'ui-react-native']);
  const s = run(path.join(both, 'ui', 'tooling', 'ui-structure.cjs'), ['check', '--root', tmp('react-empty')]);
  eq('UI-SCK-37 stack/react and stack/ui-react-native together are a usage error', '2||ui-structure: stack/react and stack/ui-react-native both read .tsx files; select one of the two layers\n', `${s.status}|${s.stdout}|${s.stderr}`);
  check('UI-RCT-2 the layer ships no role', !fs.existsSync(path.join(repo, 'stack', 'react', 'roles')));
  eq('UI-RCT-52 the layer ships exactly one fragment', 'react-structure.yml', fs.readdirSync(path.join(repo, 'stack', 'react', 'ci')).join(' '));
}

finish('stack/react reads the JSX of the entity folders: the containers, the Outlet slot, the uses by import and everything else foreign');
