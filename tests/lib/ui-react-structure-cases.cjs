'use strict';
// Cases of tests/ui-react-structure.test.sh (agent-core Task #1402; facts UI-RCT-23 to UI-RCT-28, UI-RCT-34, UI-RCT-35,
// UI-RCT-40 to UI-RCT-50, UI-RCT-54, UI-RCT-55), and of the texts, the job and the local check of the layer (UI-RCT-20 to
// UI-RCT-22, UI-RCT-29 to UI-RCT-33, UI-RCT-52, UI-RCT-53, UI-RCT-56), and of UI-RCT-5, UI-RCT-36, UI-RCT-51, UI-RCT-58
// and UI-RCT-59, UI-RCT-71, UI-RCT-72 and UI-PAL-18.
//
//   0 - the shipped texts: the anchors and the statements of structure.md and invariants.md, the index rows, the CI
//       fragment and the manifest.
//   A - one clean tree exits 0 and prints the OK line alone; it holds the borderline cases of every rule that must NOT
//       be reported.
//   B - one violating fixture per rule: the clean tree with one change; stdout is exactly the finding lines and the
//       summary line, the exit code is 1.
//   C - the order of findings, a usage error, and the application root of `.claude/project-layout.json`.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { reached } = require('./case-guard.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const CHECKER = path.join(ROOT, 'stack', 'react', 'tooling', 'react-structure.mjs');
const failures = [];
let ran = 0;
function eq(name, expected, actual) {
  ran += 1;
  if (expected !== actual) failures.push(`FAIL [${name}]: expected [${expected}], got [${actual}]`);
}

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-react-structure-'));
process.on('exit', () => fs.rmSync(scratch, { recursive: true, force: true }));

const BTN = 'src/ui/base/inputs/button';
const CARD = 'src/features/orders/blocks/card';
const passport = (dir, id, styles, level = 'base') => JSON.stringify({
  id, level, ...(level === 'block' ? { builtFrom: ['DS-BUTTON'] } : {}), version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `${dir}/design/default.html` }],
  events: [], textSlots: [], styles: [`${dir}/design/${styles}.css`],
});
const described = (body) => `/** What it is; its props and callbacks. */\n${body}\n`;
const unit = (dir, name, body) => ({
  [`${dir}/${name}.tsx`]: described(body ?? `export function ${name}() {\n  return <div />;\n}`),
  [`${dir}/${name}.test.tsx`]: 'export {};\n',
});

const SCREEN = 'src/features/orders/screens/list';
const list = (jsx, extra = '') => `import './design/list.css';
import { Outlet } from 'react-router';
import { Fragment } from 'react';
import { Button } from '../../../../ui/base/inputs/button/Button';
import { Row } from '../../blocks/row/Row';
import { Bar } from '@palette/base/inputs/bar/Bar';
import { Card } from '../../../../components';
import { useList } from './useList';
${extra}
/** The list screen. */
export function List() {
  const rows = useList();
  return (
    ${jsx}
  );
}
`;

// The clean tree: every borderline case that is no finding lives in it.
const BASE = {
  'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@palette/*': ['src/ui/*'] } } }),
  // the entry of the application is no component; global stylesheets are imported there
  'src/main.tsx': "import './design-tokens.css';\nimport './global.css';\nrender(<App />);\n",
  'src/design-tokens.css': '',
  'src/global.css': '',
  // a palette element: exactly 5 files (the limit), a `_support/` folder outside the count, a design/ folder that is
  // never read, a story (which may style), a text with an apostrophe and a backtick before a described component
  [`${BTN}/Button.tsx`]: `// implements DS-BUTTON@1
import './design/button.css';
/** A button: label. */
export function Button({ label }: { label: string }) {
  return <button type="button" title="Save">{label} isn't \`here\`</button>;
}
`,
  [`${BTN}/Button.test.tsx`]: 'export {};\n',
  [`${BTN}/Button.stories.tsx`]: "export const A = () => <div style={{ color: 'red' }} />;\n",
  [`${BTN}/index.ts`]: 'export {};\n',
  [`${BTN}/notes.md`]: '',
  [`${BTN}/design/button.css`]: '',
  [`${BTN}/design/default.html`]: '<style></style>\n',
  [`${BTN}/design/button.json`]: passport(BTN, 'DS-BUTTON', 'button'),
  [`${BTN}/design/Sample.jsx`]: 'export {};\n',
  [`${BTN}/design/Two.tsx`]: 'export {};\n',
  // a second element, linked through a path alias
  'src/ui/base/inputs/bar/Bar.tsx': "// implements DS-BAR@1\nimport '@palette/base/inputs/bar/design/bar.css';\n/** A bar. */\nexport const Bar = () => <span />;\n",
  'src/ui/base/inputs/bar/Bar.test.tsx': 'export {};\n',
  'src/ui/base/inputs/bar/design/bar.css': '',
  'src/ui/base/inputs/bar/design/default.html': '',
  'src/ui/base/inputs/bar/design/bar.json': passport('src/ui/base/inputs/bar', 'DS-BAR', 'bar'),
  'src/ui/base/inputs/_support/a.ts': '', 'src/ui/base/inputs/_support/b.ts': '', 'src/ui/base/inputs/_support/c.ts': '',
  'src/ui/base/inputs/_support/d.ts': '', 'src/ui/base/inputs/_support/e.ts': '', 'src/ui/base/inputs/_support/f.ts': '',
  'src/ui/base/inputs/_support/useIds.ts': 'export {};\n',
  'src/ui/base/inputs/_support/useIds.test.tsx': 'export {};\n',
  // a barrel outside ui and features that re-exports a palette component
  'src/components.ts': "export { Bar as Card } from './ui/base/inputs/bar/Bar';\n",
  // a feature: a screen with its own stylesheet and hook, a block, a private helper that is not exported, routing
  'src/features/orders/index.ts': 'export {};\n',
  [`${SCREEN}/List.tsx`]: list(`<main title={t('orders')}>
      {/* a comment is no text */}
      <Fragment>
        <Button label={t('ok')} />
        <Row />
        <Bar />
        <Card title="on a component it is a prop" />
      </Fragment>
      <>{rows.map((r) => <li key={r}>{r}</li>)}{' '}{\`\${rows}\`}</>
      <Outlet />
    </main>`),
  [`${SCREEN}/List.test.tsx`]: 'export const x = <p>in a test</p>;\n',
  [`${SCREEN}/useList.ts`]: "export const useList = () => ['a'];\n",
  [`${SCREEN}/useList.test.ts`]: 'export {};\n',
  [`${SCREEN}/design/list.css`]: '',
  ...unit('src/features/orders/blocks/row', 'Row', "function Row() {\n  return <div />;\n}\nexport { Row };"),
  // a block of a feature that declares an element is a palette component: it links the stylesheet of its element
  [`${CARD}/Card.tsx`]: "// implements DS-CARD@1\nimport './design/card.css';\n/** A card. */\nexport const Card = () => <div />;\n",
  [`${CARD}/Card.test.tsx`]: 'export {};\n',
  [`${CARD}/design/card.css`]: '',
  [`${CARD}/design/default.html`]: '',
  [`${CARD}/design/card.json`]: passport(CARD, 'DS-CARD', 'card', 'block'),
  'src/features/orders/routing/routes.tsx': "const Lazy = lazy(() => import('../screens/list/List'));\nexport const routes = [];\n",
  'src/features/orders/hooks/useOrders.ts': 'export {};\n',
  'src/features/orders/hooks/useOrders.test.tsx': 'export {};\n',
  ...unit('src/app/layouts/shell', 'Shell', 'export default function Shell() {\n  return <div><Outlet /></div>;\n}'),
  // a private helper beside the one exported component: it needs no description of its own
  'src/app/routing/Guard.tsx': 'function Helper() {\n  return null;\n}\n/** A guard. */\nexport default memo(function () {\n  return <Helper />;\n});\n',
  'src/app/routing/Guard.test.tsx': 'export {};\n',
  // the other forms of an exported declaration
  ...unit('src/app/boundary', 'Boundary', 'export class Boundary extends Component {}'),
  ...unit('src/app/memoed', 'Memoed', 'const Memoed = () => null;\nexport default memo(Memoed);'),
  'src/core/hooks/useSession.ts': 'export {};\n',
  'src/core/hooks/useSession.test.ts': 'export {};\n',
  // disables of unrelated rules and in a string
  'src/core/notes.ts': "/* eslint-disable no-console */\n// eslint-disable-line no-console -- boundaries/dependencies is only the reason\n/* eslint-disable */\nexport const s = '/* eslint-disable boundaries/dependencies */';\n",
  'src/node_modules/pkg/Bad.jsx': "/* eslint-disable boundaries/dependencies */\n",
};

let caseNo = 0;
// The clean tree with `change` (null removes a file), written below a fresh directory.
function tree(change = {}, prefix = '') {
  const dir = path.join(scratch, `case${++caseNo}`);
  for (const [rel, text] of Object.entries({ ...BASE, ...change })) {
    if (text === null) continue;
    const file = path.join(dir, prefix, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return dir;
}
const run = (cwd, args = ['src']) => {
  const r = spawnSync(process.execPath, [CHECKER, ...args], { cwd, encoding: 'utf8' });
  return { status: r.status, out: (r.stdout || '').trimEnd(), err: r.stderr || '' };
};
const lines = (findings) => [...findings.map(([at, rule, message]) => `${at}: [react-structure/${rule}] ${message}`), `react-structure: ${findings.length} findings`].join('\n');
// expect(name, change, ...[place, rule, message]): the change gives exactly these findings, in this order.
function expect(name, change, ...findings) {
  const got = run(tree(change));
  eq(`${name} (exit)`, findings.length === 0 ? 0 : 1, got.status);
  eq(`${name} (stdout)`, findings.length === 0 ? 'react-structure: OK' : lines(findings), got.out + (got.err === '' ? '' : `\nSTDERR ${got.err}`));
}

// ---- 0: the shipped texts, the job and the local check ----------------------------------------------------------------
{
  const read = (f) => fs.readFileSync(path.join(ROOT, 'stack', 'react', ...f.split('/')), 'utf8').replace(/\r/g, '');
  // the anchors of a topic file, each above its own heading, and the text of each section
  const sections = (file) => {
    const parts = read(file).split(/^<!-- id: ([a-z-]+) -->\n## /m);
    const out = new Map();
    for (let i = 1; i < parts.length; i += 2) out.set(parts[i], parts[i + 1]);
    return out;
  };
  const structure = sections('structure.md');
  const invariants = sections('invariants.md');
  eq('UI-RCT-20 structure.md holds the nine anchors', 'palette unit-folder palette-size feature no-shared-feature routing backend-map description stack', [...structure.keys()].join(' '));
  eq('UI-RCT-21 invariants.md holds the ten anchors', 'layers feature-entry adapter-wiring data-flow own-model no-literal-text hide-not-deny heavy-islands styles-and-behaviour linter', [...invariants.keys()].join(' '));
  for (const [file, map] of [['structure.md', structure], ['invariants.md', invariants]]) {
    for (const [anchor, body] of map) {
      eq(`UI-RCT-20 UI-RCT-21 ${file}#${anchor} says who checks its rules`, true, /react-structure|ESLint config|Reviewer/.test(body));
    }
  }
  const says = (name, map, anchor, ...texts) => {
    for (const text of texts) eq(`${name} #${anchor} says: ${text}`, true, (map.get(anchor) ?? '').includes(text));
  };
  says('UI-RCT-29', structure, 'stack', 'Components are functions', 'only for an error boundary', 'No state, data, form or translation library is prescribed', 'headless component library');
  says('UI-RCT-30', invariants, 'layers', '`core` imports no other layer', 'a base element imports no `core`', 'the only folder of `core` that may import `react`', '`core` holds no `.tsx` file but a test');
  says('UI-RCT-31', invariants, 'feature-entry', 'only through `index.ts`, without cycles');
  says('UI-RCT-31', invariants, 'adapter-wiring', 'Only `app` wires adapters', 'context providers');
  says('UI-RCT-32', invariants, 'data-flow', 'keyed by entity id', 'down through props', 'callback props and commands into `core`', 'A base element has props only', 'calls no HTTP');
  says('UI-RCT-33', invariants, 'no-literal-text', 'translation keys only', 'machine-readable code');
  says('UI-RCT-33', invariants, 'heavy-islands', 'thin React wrapper that lies outside `core`');
  says('UI-RCT-56', structure, 'unit-folder', 'in `src/core/hooks/`', 'in the folder of that unit', 'in `src/features/<feature>/hooks/`', 'in the `_support/` of the group', 'needs no folder of its own');

  const rows = read('index.md').split('\n').filter((l) => /^\| [a-z-]+ \|/.test(l) && !l.startsWith('| role '));
  const routed = (role, file) => rows.filter((l) => l.startsWith(`| ${role} | ${file} |`));
  eq('UI-RCT-22 coder and reviewer read invariants.md always', 2, ['coder', 'reviewer'].filter((r) => routed(r, 'invariants.md').some((l) => l.endsWith('| always |'))).length);
  eq('UI-RCT-22 every row has a non-empty when', true, rows.every((l) => /\| (always|on-demand: \S.*) \|$/.test(l)));
  eq('UI-RCT-22 tech-writer is routed to the backend map and the description, qa to the invariants', true,
    routed('tech-writer', 'structure.md').some((l) => l.includes('structure.md#backend-map, structure.md#description')) && routed('qa', 'invariants.md').length === 1);
  for (const role of ['coder', 'reviewer']) {
    const row = routed(role, 'structure.md').find((l) => l.includes('`react-structure` is red'));
    for (const rule of ['unit-folder', 'unit-test', 'screen-test', 'palette-size', 'feature-index', 'feature-layout', 'palette', 'description', 'feature-styles', 'inline-styles', 'screen-template', 'palette-styles', 'disable-ban', 'jsx-file']) {
      eq(`UI-RCT-22 the red-job row of ${role} maps ${rule}`, true, (row ?? '').includes(`\`${rule}\``));
    }
    eq(`UI-RCT-22 the red-job row of ${role} maps inline-styles to the styles and jsx-file to the unit folder`, true,
      /`jsx-file` structure\.md#unit-folder/.test(row ?? '') && /`inline-styles`[^;]*?invariants\.md#styles-and-behaviour/.test(row ?? ''));
  }

  const yaml = require('./mini-yaml.cjs');
  const job = yaml.parse(read('ci/react-structure.yml'));
  eq('UI-RCT-52 the job is interruptible, in verify, and extends the defaults, then the project hook', 'verify true .react-structure-defaults,.react-structure-project',
    `${job['react-structure'].stage} ${job['react-structure'].interruptible} ${job['react-structure'].extends}`);
  eq('UI-RCT-52 the script runs the checker on src', 'node .claude/stack/react/tooling/react-structure.mjs src', job['.react-structure-defaults'].script.join('\n'));
  eq('UI-RCT-52 the job is blocking and has no filter but the exclusion rule', false, /allow_failure|only:|except:|changes:/.test(read('ci/react-structure.yml')));
  const manifest = JSON.parse(read('layer.json'));
  eq('UI-RCT-53 the local check runs the command of the job', JSON.stringify([{ name: 'react-structure', command: job['.react-structure-defaults'].script[0] }]), JSON.stringify(manifest.localChecks));
  says('UI-RCT-34 UI-RCT-47', invariants, 'styles-and-behaviour', 'a `<style>` element in any file under the features', '(`feature-styles`)', 'a `<style>` element outside the features (`inline-styles`)');
  says('UI-RCT-46 UI-RCT-47 UI-RCT-49', invariants, 'styles-and-behaviour', 'CSS Modules, the `style` prop and `<style>` elements (`inline-styles`, under the features `feature-styles`) and the JSX of feature components (`screen-template`)');
  says('UI-RCT-34 UI-RCT-71', invariants, 'styles-and-behaviour', 'a palette component may set the custom properties that its element lists in `customProperties`', "`style={{ '--fill': value } as CSSProperties}`", 'on the root of the element', 'every other `style` is a finding');
  says('UI-RCT-51', invariants, 'styles-and-behaviour', '`createElement`', '`cloneElement`', 'the Reviewer rejects');
  says('UI-RCT-36', invariants, 'linter', 'path aliases', '`import/resolver`');
  says('UI-RCT-59', invariants, 'styles-and-behaviour', 'components of the same file', 'judged as that import');
  eq('UI-RCT-5 the README says that selecting the layer switches on a blocking job that existing code can turn red', true,
    /blocking job `react-structure` judges the whole source directory[^\n]*existing code[^\n]*turns it red/.test(read('README.md')));
  eq('UI-RCT-53 the README names the local check', true, read('README.md').includes('`localChecks` entry `react-structure`'));
}

// ---- A: the clean tree -----------------------------------------------------------------------------------------------
expect('UI-RCT-40 UI-RCT-41 the clean tree prints the OK line alone', {});

// ---- B: one violation per rule ---------------------------------------------------------------------------------------
const row = 'src/features/orders/blocks/row';
expect('UI-RCT-55 UI-RCT-24 jsx-file: a .jsx file, a test or a story too', { 'src/core/a.jsx': '', 'src/ui/x.test.jsx': '' },
  ['src/core/a.jsx', 'jsx-file', '.jsx file, the code is TypeScript'],
  ['src/ui/x.test.jsx', 'jsx-file', '.jsx file, the code is TypeScript']);
expect('UI-RCT-43 UI-RCT-25 unit-folder: two components in one folder', unit('src/app/layouts/shell', 'Side'),
  ['src/app/layouts/shell', 'unit-folder', 'holds 2 components, one per folder']);
expect('UI-RCT-43 unit-test: a component without its test', { [`${row}/Row.test.tsx`]: null },
  [`${row}/Row.tsx`, 'unit-test', 'no Row.test.tsx beside it']);
expect('UI-RCT-43 screen-test: a screen without its test', { [`${SCREEN}/List.test.tsx`]: null },
  [`${SCREEN}/List.tsx`, 'screen-test', 'no List.test.tsx beside it']);
expect('UI-RCT-43 UI-RCT-42 unit-test: a hook without its test, also under screens/', { [`${SCREEN}/useList.test.ts`]: null },
  [`${SCREEN}/useList.ts`, 'unit-test', 'no useList.test.ts beside it']);
expect('UI-RCT-44 UI-RCT-26 palette-size: six files in a palette folder', { [`${BTN}/x.md`]: '' },
  [BTN, 'palette-size', '6 files, at most 5']);
expect('UI-RCT-44 UI-RCT-27 feature-index: a feature without index.ts', { 'src/features/orders/index.ts': null },
  ['src/features/orders', 'feature-index', 'no index.ts']);
expect('UI-RCT-44 feature-layout: a component outside screens/ and blocks/', unit('src/features/orders/routing', 'Menu'),
  ['src/features/orders/routing/Menu.tsx', 'feature-layout', 'component outside screens/ and blocks/']);
expect('UI-RCT-44 feature-layout: a component directly in layouts/', unit('src/app/layouts', 'Frame'),
  ['src/app/layouts/Frame.tsx', 'feature-layout', 'component directly in layouts/, not in its own folder']);
expect('UI-RCT-44 palette: a palette folder without a component', { 'src/ui/base/inputs/empty/a.ts': '' },
  ['src/ui/base/inputs/empty', 'palette', 'folder holds no palette element; non-element helpers belong in _support/']);
expect('UI-RCT-44 palette: a component outside its element folder', unit('src/ui/base/inputs', 'Loose'),
  ['src/ui/base/inputs/Loose.tsx', 'palette', 'component outside its element folder <group>/<name>/']);

const plain = (body) => ({ [`${row}/Row.tsx`]: body });
const noDescription = (line) => [`${row}/Row.tsx:${line}`, 'description', 'public component has no description comment'];
expect('UI-RCT-45 UI-RCT-28 description: a named export without a comment', plain("import './x';\nexport function Row() {\n  return null;\n}\n"), noDescription(2));
expect('UI-RCT-45 description: a comment with one star is none', plain('/* the row */\nexport const Row = () => null;\n'), noDescription(2));
expect('UI-RCT-45 description: an empty comment is none', plain('/** - */\nexport default class Row {}\n'), noDescription(2));
expect('UI-RCT-45 description: a comment that does not stand before the declaration', plain('/** A row. */\nconst a = 1;\nexport default function Row() {\n  return null;\n}\n'), noDescription(3));
expect('UI-RCT-45 description: a declaration exported by a list', plain('const Row = () => null;\nexport { Row };\n'), noDescription(1));
expect('UI-RCT-45 description: a declaration exported by default, described only at the export', plain('const Row = () => null;\n/** A row. */\nexport default Row;\n'), noDescription(1));
expect('UI-RCT-45 description: an anonymous default export', plain('export default () => null;\n'), noDescription(1));
expect('UI-RCT-45 description: the words in JSX text are no declaration', plain("export function Row() {\n  return <p>export function Row</p>;\n}\n"),
  noDescription(1), [`${row}/Row.tsx:2`, 'screen-template', 'element <p> is not allowed in a feature template | text "export function Row" in a feature template']);

const wrappers = {
  Cast: 'Cast as React.FC',
  Checked: 'Checked satisfies FC',
  Curried: 'connect((s) => s.a)(Curried)',
  Multi: 'memo(\n  forwardRef(Multi),\n)',
  Twice: 'memo(forwardRef(Twice))',
  Typed: 'forwardRef<HTMLDivElement, P>(Typed)',
};
const wrapped = (comment) => Object.assign({}, ...Object.entries(wrappers).map(([name, value]) => ({
  [`src/app/${name.toLowerCase()}/${name}.tsx`]: `${comment}function ${name}() {\n  return null;\n}\nexport default ${value};\n`,
  [`src/app/${name.toLowerCase()}/${name}.test.tsx`]: 'export {};\n',
})));
expect('UI-RCT-45 description: a described declaration behind wrappers, type arguments, as and satisfies', wrapped('/** It. */\n'));
expect('UI-RCT-45 description: the same forms without a comment are reported at the declaration', wrapped(''),
  ...Object.keys(wrappers).map((name) => [`src/app/${name.toLowerCase()}/${name}.tsx:1`, 'description', 'public component has no description comment']));
expect('UI-RCT-45 description: a comment before an inline default export that names the component', plain('/** A row. */\nexport default memo(function Row() {\n  return null;\n});\n'));

const styled = (extra) => ({ [`${row}/Row.tsx`]: `${extra}\n/** A row. */\nexport const Row = () => <div />;\n` });
expect('UI-RCT-46 feature-styles: a style file in a feature', { [`${row}/row.scss`]: '' },
  [`${row}/row.scss`, 'feature-styles', 'style file in a feature']);
expect('UI-RCT-46 UI-RCT-34 feature-styles: a block of a feature imports a stylesheet', styled("import '../../../../global.css';"),
  [`${row}/Row.tsx:1`, 'feature-styles', 'stylesheet imported in a feature component']);
expect('UI-RCT-46 feature-styles: a screen imports another stylesheet besides its own',
  { [`${SCREEN}/List.tsx`]: list('<main />', "import './design/two.css';") },
  [`${SCREEN}/List.tsx:1`, 'feature-styles', 'stylesheet imported in a feature component'],
  [`${SCREEN}/List.tsx:9`, 'feature-styles', 'stylesheet imported in a feature component']);
expect('UI-RCT-46 feature-styles: a screen whose single stylesheet is not its own',
  { [`${SCREEN}/List.tsx`]: list('<main />').replace('./design/list.css', '../../../../global.css') },
  [`${SCREEN}/List.tsx:1`, 'feature-styles', 'stylesheet imported in a feature component']);
expect('UI-RCT-46 UI-RCT-47 one finding per <style>: a palette component of a feature and a non-component file under features',
  {
    [`${CARD}/Card.tsx`]: "// implements DS-CARD@1\nimport './design/card.css';\n/** A card. */\nexport const Card = () => <style />;\n",
    'src/features/orders/routing/helpers.tsx': 'export const h = () => <style />;\n',
  },
  [`${CARD}/Card.tsx:4`, 'feature-styles', '<style> element in a component'],
  ['src/features/orders/routing/helpers.tsx:1', 'feature-styles', '<style> element in a component']);
expect('UI-RCT-47 inline-styles: a <style> element in a layout and a support file, not in a test',
  {
    'src/app/layouts/shell/Shell.tsx': described('export default function Shell() {\n  return <style />;\n}'),
    'src/ui/base/inputs/_support/s.tsx': 'export const s = () => <style />;\n',
    'src/app/layouts/shell/Shell.test.tsx': 'export const t = () => <style />;\n',
  },
  ['src/app/layouts/shell/Shell.tsx:3', 'inline-styles', '<style> element in a component'],
  ['src/ui/base/inputs/_support/s.tsx:1', 'inline-styles', '<style> element in a component']);
expect('UI-RCT-46 feature-styles: a <style> element', plain(described('export const Row = () => (\n  <style>{`a {}`}</style>\n);')),
  [`${row}/Row.tsx:3`, 'feature-styles', '<style> element in a component']);

expect('UI-RCT-47 UI-RCT-34 inline-styles: a style prop, in a palette and outside every layer',
  { 'src/app/x.tsx': 'export const x = (\n  <div\n    style={{ top: 0 }}\n  />\n);\n', 'src/core/y.js': 'export const y = <Box style="a" />;\n' },
  ['src/app/x.tsx:3', 'inline-styles', 'style prop'],
  ['src/core/y.js:1', 'inline-styles', 'style prop']);
expect('UI-RCT-47 inline-styles: a CSS Module, imported statically and dynamically',
  { 'src/app/x.ts': "import css from './a.module.css';\nconst b = () => import('./b.module.scss?inline');\n" },
  ['src/app/x.ts:1', 'inline-styles', 'CSS Module import'],
  ['src/app/x.ts:2', 'inline-styles', 'CSS Module import']);
expect('UI-RCT-47 inline-styles: a CSS Module named by a template literal without substitutions',
  { 'src/app/x.ts': "const a = () => import(`./a.module.css`);\nconst b = () => import(`./${name}.module.css`);\n" },
  ['src/app/x.ts:1', 'inline-styles', 'CSS Module import']);
expect('UI-RCT-58 screen-template: a feature component whose JSX cannot be read is a finding',
  { [`${row}/Row.tsx`]: '/** A row. */\nexport const Row = () => <div>\n' },
  [`${row}/Row.tsx:2`, 'screen-template', 'the JSX cannot be read: unterminated JSX element']);
expect('UI-SCK-36 the checker reads a file with a division behind a keyword-named property and a postfix operator',
  { 'src/core/a.tsx': 'export const x = (a: any) => <div title={String(a.of / 2)}>q</div>;\n', 'src/core/b.tsx': 'export const x = (a: any) => <div title={String(a! / 2)}>q</div>;\n' });
expect('UI-RCT-47 inline-styles: a file whose JSX cannot be read is a finding', { 'src/app/x.tsx': 'export const x = <div>\n' },
  ['src/app/x.tsx:1', 'inline-styles', 'the JSX cannot be read: unterminated JSX element']);

const button = (imports, body = '<button />') => ({ [`${BTN}/Button.tsx`]: `// implements DS-BUTTON@1\n${imports}\n/** A button. */\nexport const Button = () => ${body};\n` });
const differs = (line, message) => [`${BTN}/Button.tsx:${line}`, 'palette-styles', `linked styles differ from the spec: ${message}`];
expect('UI-RCT-48 UI-RCT-34 palette-styles: the wrong stylesheet', button("import './design/other.css';"),
  differs(2, `missing ${BTN}/design/button.css; extra ${BTN}/design/other.css`));
for (const file of ['button.frame.css', 'button.frame.inline.css']) {
  expect(`UI-WEB-620 palette-styles: a component that imports ${file}, the frame stylesheet of the samples`, { ...button(`import './design/button.css';\nimport './design/${file}';`), [`${BTN}/design/${file}`]: '' },
    differs(2, `extra ${BTN}/design/${file}`));
}
expect('UI-RCT-48 palette-styles: no stylesheet, on the line of the declaration', button(''),
  differs(4, `missing ${BTN}/design/button.css`));
expect('UI-RCT-48 palette-styles: an unknown element', { [`${BTN}/Button.tsx`]: '// implements DS-NOPE@1\n/** A button. */\nexport const Button = () => <button />;\n' },
  [`${BTN}/Button.tsx`, 'palette-styles', 'no entity with id DS-NOPE']);
expect('UI-RCT-48 UI-RCT-47 palette-styles: a <style> element is no finding of this rule', button("import './design/button.css';", '<style />'),
  [`${BTN}/Button.tsx:4`, 'inline-styles', '<style> element in a component']);

const screen = (jsx, extra) => ({ [`${SCREEN}/List.tsx`]: list(jsx, extra) });
const template = (line, message) => [`${SCREEN}/List.tsx:${line}`, 'screen-template', message];
const element = (name) => `element <${name}> is not allowed in a feature template`;
expect('UI-RCT-49 screen-template: an element that is no container', screen('<p />'), template(14, element('p')));
expect('UI-RCT-49 screen-template: a library component, a provider and an unknown name',
  screen('<div>\n      <Link />\n      <Ctx.Provider />\n      <Unknown />\n    </div>', "import { Link } from 'react-router';"),
  template(15, element('Link')), template(16, element('Ctx.Provider')), template(17, element('Unknown')));
expect('UI-RCT-49 screen-template: a component imported from app or from core',
  screen('<div>\n      <Shell />\n      <Model />\n    </div>', "import Shell from '../../../../app/layouts/shell/Shell';\nimport { Model } from '../../../../core/model';"),
  template(16, element('Shell')), template(17, element('Model')));

// a tag per constant or helper of the file
const own = (declarations, tags) => screen(`<div>\n${tags.map((t) => `      <${t} />`).join('\n')}\n    </div>`, declarations.join('\n'));
// the line of the first tag of own()
const firstTag = (declarations) => 14 + declarations.join('\n').split('\n').length;
const local = [
  "import { forwardRef, lazy, memo } from 'react';",
  "import { Outlet } from 'react-router';",
  'function Plain() {\n  return <div />;\n}',
  'class Boundary {}',
  'const Arrow: (p: P) => Node = ({ a }) => <div />;',
  'const Memo = memo(() => <div />);',
  'const Ref = React.forwardRef<HTMLDivElement, P>(function Ref(p, ref) {\n  return <div />;\n});',
  'const Both = memo(forwardRef(Plain));',
  'const Aliased = Button;',
  'const Wrapped = memo(Button, same);',
  'const Cast = Button as React.FC;',
  'const Slot = Outlet;',
  "const Late = lazy(() => import('../../blocks/row/Row'));",
  "const Named = lazy(() =>\n  import('../../../../ui/base/inputs/bar/Bar').then((m) => ({ default: m.Bar })),\n);",
];
expect('UI-RCT-59 screen-template: a helper, a wrapped local function and a wrapper or alias of an allowed import are tags',
  own(local, ['Plain', 'Boundary', 'Arrow', 'Memo', 'Ref', 'Both', 'Aliased', 'Wrapped', 'Cast', 'Slot', 'Late', 'Named']));
const outside = [
  "import { forwardRef, lazy, memo } from 'react';",
  "import { Link } from 'react-router';",
  'const Alias = Link;',
  'const Memo = memo(Link);',
  'const Ref = memo(forwardRef(Link));',
  "const Package = lazy(() => import('chart-library'));",
  "const Shell = lazy(() => import('../../../../app/layouts/shell/Shell'));",
  'const Member = Ctx.Provider;',
  'const Made = useMemo(() => Link, []);',
  "const Tag = 'p';",
  'const Loop = memo(Loop);',
];
const names = ['Alias', 'Memo', 'Ref', 'Package', 'Shell', 'Member', 'Made', 'Tag', 'Loop'];
expect('UI-RCT-59 screen-template: a wrapper or alias of an import from outside, and a constant that is no component of the file',
  own(outside, names), ...names.map((name, i) => template(firstTag(outside) + i, element(name))));
// one constant of the file as the only tag: a component of the file or an allowed import, so no finding
const tag = (name, declaration) => expect(name, own(["import { forwardRef, lazy, memo } from 'react';", declaration], ['X']));
const typed = {
  'an object type with semicolons': 'const X: React.FC<{ a: string; b: string }> = () => <div />;',
  'a type over several lines': 'const X: FC<{\n  a: string;\n  b: string;\n}> = memo(Button);',
  'nested generics': 'const X: FC<Readonly<Record<string, Array<{ a: string; b: string }>>>> = () => <div />;',
  'a function type with its own arrow': 'const X: (p: { a: string; b: string }) => Array<() => void> = (p) => <div />;',
  'a union type over several lines': "const X:\n  | FC<{ a: 'x'; b: string }>\n  | null = () => <div />;",
  'string literal types that hold a bracket, a semicolon and =': "const X: FC<{ a: '>' | '(' | ';' | '=' | '}'; b: string }> = () => <div />;",
  'a comment in the type': 'const X: FC<{\n  a: string; // = ; >\n}> = () => <div />;',
  'type arguments of the wrapper with semicolons': 'const X = forwardRef<HTMLDivElement, {\n  a: string;\n  b: string;\n}>((p, ref) => <div />);',
  'as after the value': 'const X = memo(Button) as React.FC<{ a: string; b: string }>;',
  'satisfies after an alias, over several lines': 'const X = Button satisfies FC<{\n  a: string;\n}>;',
  'a parenthesized function with as': 'const X = (() => <div />) as FC<{ a: string; b: string }>;',
  'an unbalanced bracket in a string inside the wrapper': "const X = memo(() => <Button label={t('(')} />);",
};
for (const [label, declaration] of Object.entries(typed)) tag(`UI-RCT-59 screen-template: a component of the file behind ${label}`, declaration);
expect('UI-RCT-59 screen-template: a type with semicolons hides no outside import',
  own(["import { Link } from 'react-router';", 'const X: FC<{ a: string; b: string }> = Link;'], ['X']), template(16, element('X')));

// lazy under another name is judged by what it imports
const lazyNames = { 'renamed on import': ["import { lazy as load } from 'react';", 'load'], 'of React': ["import React from 'react';", 'React.lazy'], 'of a namespace import': ["import * as R from 'react';", 'R.lazy'], 'of a default import': ["import R from 'react';", 'R.lazy'] };
for (const [label, [head, call]] of Object.entries(lazyNames)) {
  expect(`UI-RCT-59 screen-template: lazy ${label} of an allowed import is a tag`, own([head, `const X = ${call}(() => import('../../blocks/row/Row'));`], ['X']));
  expect(`UI-RCT-59 screen-template: lazy ${label} of an outside import is a finding`, own([head, `const X = ${call}(() => import('chart-library'));`], ['X']), template(16, element('X')));
}
expect('UI-RCT-59 screen-template: a hook renamed on import is no wrapper',
  own(["import { useMemo as keep } from 'react';", 'const X = keep(() => Button, []);'], ['X']), template(16, element('X')));

// a curried call is judged by the argument of its last call
const curried = (target) => ["import { Link } from 'react-router';", 'const mapState = (s) => s;', `const X = connect(mapState)(${target});`];
expect('UI-RCT-59 screen-template: a curried wrapper of an allowed import is a tag', own(curried('Button'), ['X']));
expect('UI-RCT-59 screen-template: a curried wrapper of an outside import is a finding', own(curried('Link'), ['X']), template(17, element('X')));

expect('UI-RCT-59 screen-template: the JSX of a helper is held to the same rules',
  screen('<Helper />', 'const Helper = () => <p>x</p>;'), template(9, `${element('p')} | text "x" in a feature template`));
expect('UI-RCT-49 screen-template: literal text, also as a string or a template literal in braces',
  screen('<div>\n      Save\n      <Button>{\'Ok\'}</Button>\n      <li>{`n ${rows}`}</li>\n    </div>'),
  template(15, 'text "Save" in a feature template'), template(16, 'text "Ok" in a feature template'), template(17, 'text "n" in a feature template'));
expect('UI-RCT-49 screen-template: a literal text attribute on a container',
  screen("<div title=\"Save\" aria-label={'x'} alt={t('a')} />"),
  template(14, 'attribute title on <div> holds visible text | attribute aria-label on <div> holds visible text'));
expect('UI-RCT-49 screen-template: an element inside an expression is judged', screen('<ul>{rows && <span />}</ul>'), template(14, element('span')));

const banned = (at, names) => [at, 'disable-ban', `inline disable names ${names}`];
expect('UI-RCT-50 UI-RCT-35 disable-ban: a comment in JSX braces after a backtick in text, a line form, an HTML file, a test',
  {
    'src/app/x.tsx': "export const x = <p>a ` b</p>;\nexport const y = (\n  <div>\n    {/* eslint-disable react-boundaries/no-cycle */}\n  </div>\n);\n",
    'src/core/a.ts': '// eslint-disable-line boundaries/dependencies\n',
    'src/core/b.test.ts': '/* eslint-disable @eslint-community/eslint-comments/no-restricted-disable, react-boundaries/core-no-react */\n',
    'src/index.html': '<!-- eslint-disable boundaries/dependencies -->\n',
  },
  banned('src/app/x.tsx:4', 'react-boundaries/no-cycle'),
  banned('src/core/a.ts:1', 'boundaries/dependencies'),
  banned('src/core/b.test.ts:1', '@eslint-community/eslint-comments/no-restricted-disable, react-boundaries/core-no-react'),
  banned('src/index.html:1', 'boundaries/dependencies'));

// ---- the `style` of a palette component --------------------------------------------------------------------------------
{
  const BAR = 'src/ui/base/inputs/bar';
  const spec = (dir, id, styles, more) => ({ [`${dir}/design/${styles}.json`]: JSON.stringify({ ...JSON.parse(passport(dir, id, styles)), ...more }) });
  const listed = (names = ['--fill', '--tone']) => spec(BTN, 'DS-BUTTON', 'button', { customProperties: names });
  // the element of the button with `element` on line 4 of its file
  const component = (element) => ({ [`${BTN}/Button.tsx`]: `// implements DS-BUTTON@1\nimport './design/button.css';\n/** A button. */\nexport const Button = () => ${element};\n` });
  const at = (message, line = 4, file = `${BTN}/Button.tsx`) => [`${file}:${line}`, 'inline-styles', message];
  const literalWanted = 'style is not an object literal: write the object in the attribute';
  const refused = (property) => `style property ${property} is not allowed: set only custom properties listed in customProperties`;

  // UI-RCT-71
  const allowed = [
    "style={{ '--fill': value }}",
    "style={{ '--fill': value } as CSSProperties}",
    "style={{ \"--fill\": `${share * 100}%`, '--tone': tone } as React.CSSProperties}",
    "style={({ '--fill': value }) as CSSProperties}",
    "style={(({ '--fill': value } as CSSProperties))}",
    "style={{ '--fill': value, } as CSSProperties}",
    "style={{ '--fill': value } as unknown as CSSProperties}",
    "style={{ '--fill': value } as CSSProperties & { '--fill': string }}",
    "style={{ '--fill': value } as Record<'--fill', string>}",
    'style={{}}',
    'style={{} as CSSProperties}',
    "style={\n  // the share\n  {\n    /* one */ '--fill' /* two */ : /* three */ value, // four\n    '--tone': tone,\n    // five\n  } as CSSProperties\n}",
    "style={{ '--fill': 'a, b: {c} }', '--tone': \"}, width: 1\" }}",
    "style={{ '--fill': `${a ? `}, width: 1` : '`'} ${{ b: 1 }.b}px`, '--tone': 1 }}",
    "style={{ '--fill': { a: 1, width: 2 }.a, '--tone': [1, 2][0] }}",
    "style={{ '--fill': format(value, { width: 2 }), '--tone': list.map((a, b) => ({ a, b })).length }}",
    "style={{ '--fill': /[,}{:]'/.test(value) ? 'x' : 'y', '--tone': total / count / 2 }}",
    "style={{ '--fill': on ? 'x' : 'y', '--tone': a! / 2 + i++ / 3 }}",
    "style={{ '--fill': <i title=\"}, width: 1\">don't, {'}'} </i>, '--tone': <>a, b: c</> }}",
    "style={{ '--fill': a < b ? 1 : 2 }}",
    "style={{ '--fill': list.some((s) => /[,}]/.test(s)) }}",
    "style={{ '--fill': /* ( */ /* why */ /[,}]/.test(value), '--tone': !/[,}]/.test(value) }}",
    "style={{ '--fill': `${a.replace(/[`}]/g, '')}`, '--tone': a.in / 2 + b.of / 2 }}",
    "style={{ '--fill': (a! / b) * (c / 2) }}",
  ];
  for (const attribute of allowed) expect(`UI-RCT-71 allowed: ${attribute}`, { ...listed(), ...component(`<button ${attribute} />`) });
  expect('UI-RCT-71 the attribute over several lines, on a nested element, the word style around it', {
    ...listed(),
    ...component("(\n  <div data-style=\"}\" title=\"style={x}\">\n    <span\n      title={'}'}\n      style\n        =\n        {{\n          '--fill': 1,\n        }}\n      {...rest}\n    />\n  </div>\n)"),
  });
  expect('UI-RCT-71 UI-PAL-18 the lists of two declared elements count together', {
    ...listed(['--fill']),
    ...spec(BAR, 'DS-BAR', 'bar', { customProperties: ['--tone'] }),
    [`${BTN}/Button.tsx`]: "// implements DS-BUTTON@1\n// implements DS-BAR@1\nimport './design/button.css';\nimport '../bar/design/bar.css';\n/** A button. */\nexport const Button = () => <button style={{ '--fill': 1, '--tone': 2 } as CSSProperties} />;\n",
  });

  // UI-RCT-72: a value that is no object literal
  for (const attribute of [
    'style={vars}', 'style={vars as CSSProperties}', 'style={make()}', 'style="--fill: 1"', "style={'--fill: 1'}", 'style={`--fill: 1`}',
    "style={on ? { '--fill': 1 } : { '--fill': 2 }}", "style={on && { '--fill': 1 }}", "style={{ '--fill': 1 } as A || other}",
    "style={{ '--fill': 1 } as A && other}", "style={{ '--fill': 1 }.x}", "style={{ '--fill': 1 } || other}",
    "style={{ '--fill': 1 } satisfies CSSProperties}", "style={({ '--fill': 1 }, other)}", "style={[{ '--fill': 1 }]}", 'style', 'style={}',
    "style={{ '--fill': 1,, width: 2 }}", "style={{ '--fill': }}", "style={{ '--fill': {} /a, width: 1, b/ 1 }}",
  ]) {
    expect(`UI-RCT-72 not an object literal: ${attribute}`, { ...listed(), ...component(`<button ${attribute} />`) }, at(literalWanted));
  }
  // UI-RCT-72: each property that is not allowed, plain and with the type assertion
  for (const [property, named] of [
    ['width: 1', 'width'], ['...rest', '...rest'], ['... make(a, b)', '... make(a, b)'], ["'--other': 1", "'--other'"],
    ['"width": 1', '"width"'], ["'--Fill': 1", "'--Fill'"], ['[name]: 1', '[name]'], ["['--fill']: 1", "['--fill']"],
    ['[\n  a  +  b\n]: 1', '[ a + b ]'], ['width', 'width'], ['get', 'get'], ["'--fill'() { return 1; }", "'--fill'"],
    ["get '--fill'() { return 1; }", "'--fill'"], ["set '--fill'(v) {}", "'--fill'"], ["async '--fill'() {}", "'--fill'"],
    ["*'--fill'() {}", "'--fill'"], ['width() {}', 'width'], ['1: 2', '1'],
  ]) {
    for (const assertion of ['', ' as CSSProperties']) {
      expect(`UI-RCT-72 property ${property}${assertion}`, { ...listed(), ...component(`<button style={{ '--fill': 1, ${property} }${assertion}} />`) },
        at(refused(named)));
    }
  }
  // text that reads like the end of a value hides no property behind it
  for (const value of ['`${a.replace(/`/g, \'\')}`', 'x<y', '<b>ok</b>', "'a\\\nb'", 'a.of / 2', 'a! / 2', 'i++ / 2', '(a! / b) * (c / 2)', 'n as Ratio<number> / 100',
    "i++ / f('(') / 1", "i++ / f(')') / 1",
    // a comment that ends like an operator or an opening bracket stands between such a `>` and the `/`
    ...['(', ',', '=', ':', '?', '&', '|', '{', ';', '[', '=>'].map((end) => `n as Ratio<number> // ${end}\n / 100`)]) {
    expect(`UI-RCT-72 a property behind ${value}`, { ...listed(), ...component(`<button style={{ '--fill': ${value}, width: 1 / 1 }} />`) },
      at(refused('width')));
  }
  // what the scan passed over as a regular expression without being certain cannot pair brackets around a property
  for (const value of [
    "{ '--fill': w > /\\(/.source.length, width: 1, '--tone': w > /\\)/.source.length }",
    "{ '--fill': a + /\\(/.source, color: 'red', '--tone': a + /\\)/.source }",
    "{ '--fill': n as R<number> / f('(') / 1, width: 1, '--tone': n as R<number> / f(')') / 1 }",
    "{ '--fill': n as R<number> / 100 // (\n  , width: 1, '--tone': i++ / 100 // )\n}",
  ]) {
    expect(`UI-RCT-72 not an object literal: ${value}`, { ...listed(), ...component(`<button style={${value}} />`) }, at(literalWanted));
  }
  expect('UI-RCT-72 the messages of one line are one finding, in the order of the source, each once',
    { ...listed(), ...component("<div style={{ width: 1, '--fill': 2, '--no': 3, width: 4 }}><i style={vars} /><b style={{ width: 1 }} /></div>") },
    at(`${refused('width')} | ${refused("'--no'")} | ${literalWanted}`));
  expect('UI-RCT-72 two lines are two findings, each on the line of the attribute',
    { ...listed(), ...component('(\n  <div\n    style={{\n      top: 1,\n    }}\n  >\n    <i style={vars} />\n  </div>\n)') },
    at(refused('top'), 6), at(literalWanted, 10));
  // UI-RCT-71 UI-PAL-18: which names count
  const fill = component("<button style={{ '--fill': 1 }} />");
  expect('UI-RCT-71 an element with no list', fill, at(refused("'--fill'")));
  expect('UI-RCT-71 an element with an empty list', { ...listed([]), ...fill }, at(refused("'--fill'")));
  expect('UI-PAL-18 the list is not inherited through extends', {
    ...listed(),
    ...spec(BAR, 'DS-BAR', 'bar', { extends: 'DS-BUTTON@1' }),
    [`${BAR}/Bar.tsx`]: "// implements DS-BAR@1\nimport './design/bar.css';\nimport '../button/design/button.css';\n/** A bar. */\nexport const Bar = () => <span style={{ '--fill': 1 }} />;\n",
  }, at(refused("'--fill'"), 5, `${BAR}/Bar.tsx`));
  expect('UI-RCT-71 a declared element with no entity gives no name', {
    ...listed(),
    [`${BTN}/Button.tsx`]: "// implements DS-NOPE@1\n/** A button. */\nexport const Button = () => <button style={{ '--fill': 1 }} />;\n",
  }, [`${BTN}/Button.tsx`, 'palette-styles', 'no entity with id DS-NOPE'], at(refused("'--fill'"), 3));
  expect('UI-RCT-71 UI-RCT-47 a helper file of the element, a feature component and a file outside every layer', {
    ...listed(),
    [`${BTN}/index.ts`]: null,
    [`${BTN}/parts.tsx`]: "export const parts = () => <i style={{ '--fill': 1 }} />;\n",
    'src/features/orders/blocks/row/Row.tsx': "/** A row. */\nexport const Row = () => <div style={{ '--fill': 1 } as CSSProperties} />;\n",
    'src/app/x.tsx': "export const x = <i style={{ '--fill': 1 }} />;\n",
  }, ['src/app/x.tsx:1', 'inline-styles', 'style prop'], ['src/features/orders/blocks/row/Row.tsx:2', 'inline-styles', 'style prop'],
  [`${BTN}/parts.tsx:1`, 'inline-styles', 'style prop']);
  expect('UI-RCT-73 the style links, CSS Modules, style and <style> are checked; the link of a layout and a global import are not', {
    'src/app/layouts/shell/Shell.tsx': "import '../../../global.css';\n/** The shell. */\nexport default function Shell() {\n  return <div />;\n}\n",
    [`${BTN}/Button.tsx`]: "// implements DS-BUTTON@1\nimport './a.module.css';\n/** A button. */\nexport const Button = () => <div style={vars}><style /></div>;\n",
  }, [`${BTN}/Button.tsx:2`, 'inline-styles', 'CSS Module import'],
  [`${BTN}/Button.tsx:2`, 'palette-styles', `linked styles differ from the spec: missing ${BTN}/design/button.css; extra ${BTN}/a.module.css`],
  at(`${literalWanted} | <style> element in a component`));
}

// ---- a folder that holds only design waits for its code (UI-ANG-82) ----------------------------------------------------
{
  const LABEL = 'src/ui/base/display/label';
  const DEMO = 'src/features/demo';
  const only = { [`${LABEL}/design/label.json`]: '{}', [`${DEMO}/screens/start/design/a/start.json`]: '{}' };
  const both = `waiting for code: 2 (${DEMO}, ${LABEL})`;
  const noElement = [LABEL, 'palette', 'folder holds no palette element; non-element helpers belong in _support/'];
  const noIndex = [DEMO, 'feature-index', 'no index.ts'];
  const says = (name, dir, status, out) => {
    const got = run(dir);
    eq(`UI-ANG-82 UI-RCT-44 ${name}`, `${status}|${out}`, `${got.status}|${got.out}`);
  };
  says('only design/ in a palette folder and in a feature', tree(only), 0, `${both}\nreact-structure: OK`);
  for (const other of ['helper.ts', 'label.test.tsx', 'label.stories.tsx', 'label.d.ts', 'README.md', '.gitkeep', 'node_modules/pkg/a.js', 'sub/a.ts']) {
    says(`design/ and ${other}`, tree({ ...only, [`${LABEL}/${other}`]: '', [`${DEMO}/${other}`]: '' }), 1, lines([noIndex, noElement]));
  }
  for (const [label, sub] of [['an empty folder', ''], ['a folder with an empty design/', 'design']]) {
    const dir = tree();
    for (const at of [LABEL, DEMO]) fs.mkdirSync(path.join(dir, at, sub), { recursive: true });
    says(label, dir, 1, lines([noIndex, noElement]));
  }
  const [finding, summary] = lines([['src/features/orders', 'feature-index', 'no index.ts']]).split('\n');
  says('a waiting folder next to a finding', tree({ ...only, 'src/features/orders/index.ts': null }), 1, [finding, both, summary].join('\n'));
}

// ---- C: order, usage errors, the application root --------------------------------------------------------------------
expect('UI-RCT-41 findings are sorted by path, line and rule, one per place and rule',
  { 'src/core/a.ts': '// eslint-disable-line boundaries/x\n', 'src/app/x.tsx': 'export const x = <div style="a" style="b" />;\n' },
  ['src/app/x.tsx:1', 'inline-styles', 'style prop'], banned('src/core/a.ts:1', 'boundaries/x'));
{
  const dir = tree();
  for (const [label, args] of [['no argument', []], ['two arguments', ['src', 'src']], ['a file', ['src/main.tsx']], ['a missing directory', ['nowhere']]]) {
    const got = run(dir, args);
    eq(`UI-RCT-40 ${label} exits 2 with nothing on stdout and a message`, '2||true', `${got.status}|${got.out}|${got.err !== ''}`);
  }
  const old = run(tree({ 'design/palette/a.css': '' }));
  eq('UI-RCT-40 a directory of the old layout exits 2 with nothing on stdout', '2||true', `${old.status}|${old.out}|${old.err !== ''}`);
}
{
  const change = { [`${row}/Row.test.tsx`]: null };
  const reference = run(tree(change));
  const dir = tree(change, 'app');
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'project-layout.json'), JSON.stringify({ appRoot: 'app' }));
  for (const [where, cwd] of [['the repository root', dir], ['the application root', path.join(dir, 'app')]]) {
    const got = run(cwd);
    eq(`UI-RCT-54 started in ${where}: the findings of the project in the repository root`, `${reference.status}|${reference.out}`, `${got.status}|${got.out}`);
  }
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  console.error(`FAILED: ${failures.length} case(s)`);
  process.exit(1);
}
reached();
console.log(`OK: the structure checker of stack/react stays silent on a clean tree, reports each of its fourteen rules as one exact line, refuses a bad argument with exit 2 and works below appRoot (${ran} checks)`);
