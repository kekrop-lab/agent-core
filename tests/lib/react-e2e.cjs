// tests/lib/react-e2e.cjs — the parts of tests/react-e2e.test.sh that need no bootstrap.sh (facts UI-RCT-69, UI-RCT-70):
//   write <dir> root|app    one small React application that every local check of its layers passes, in the repository root or in
//                           app/ (named by the layout file)
//   compare <root> <app>    runs the local checks of the two consumers as delivered (.claude/tooling/layer-checks.sh and the
//                           commands of the layer manifests), requires them to pass with equal lines, then plants the same
//                           violations at the same place of both applications and requires them to be reported in both
// Node core and sh only. It shares no code with app-root-e2e.cjs: that fixture is an Angular application that fails every check.

'use strict';

const cp = require('child_process');
const path = require('path');
const { check, eq, put, finish } = require('./ui-assert.cjs');

const CHIP = 'src/ui/base/controls/chip';
const START = 'src/features/home/screens/start';

// The files of the application, relative to the application root. The stylesheets lie in the design folder of their entity.
function appFiles() {
  return {
    [`${CHIP}/design/chip.json`]: {
      level: 'base', id: 'DS-CHIP', version: 1, sizes: ['regular'], variants: [],
      states: [{ name: 'default', sample: `${CHIP}/design/samples/default.html` }], events: [], textSlots: [],
      styles: [`${CHIP}/design/chip.css`],
    },
    [`${CHIP}/design/chip.css`]: '@scope ([data-ds="DS-CHIP"], [data-ds^="DS-CHIP@"]) to ([data-ds]) { :scope { margin: 0; } }\n',
    [`${CHIP}/design/samples/default.html`]: '<span data-ds="DS-CHIP">chip</span>\n',
    [`${CHIP}/Chip.tsx`]: "import './design/chip.css';\n\n// implements DS-CHIP@1\n/** A chip; its caption. */\nexport function Chip({ label }: { label: string }) {\n  return <span data-ds=\"DS-CHIP\">{label}</span>;\n}\n",
    [`${CHIP}/Chip.test.tsx`]: 'export {};\n',
    [`${CHIP}/Chip.stories.tsx`]: "import { Chip } from './Chip';\n\nexport default { title: 'Chip', component: Chip };\nexport const Default = { parameters: { ds: 'DS-CHIP', state: 'default' } };\n",
    'src/features/home/index.ts': "export { Start } from './screens/start/Start';\n",
    [`${START}/Start.tsx`]: "import './design/start.css';\nimport { Chip } from '../../../../ui/base/controls/chip/Chip';\n\n/** The start screen. */\nexport function Start({ title }: { title: string }) {\n  return (\n    <main>\n      <Chip label={title} />\n    </main>\n  );\n}\n",
    [`${START}/Start.test.tsx`]: 'export {};\n',
    [`${START}/design/start.css`]: '.start { margin: 0; }\n',
    'src/main.tsx': "import '../design/style/tokens.css';\n",
    'src/core/use.ts': "t('a');\n",
    'design/style/tokens.css': ':root { --gap: 1px; }\n',
    'locales/en.json': { a: 'x' },
    'locales/de.json': { a: 'x' },
  };
}

// Where each planted violation lies below the application root, and the line that reports it.
const PLANTED = [
  ['src/planted.ts', '// implements DS-PLANTED@1\nexport const planted = 1;\n', 'UNKNOWN src/planted.ts: DS-PLANTED@1'],
  ['locales/en.json', { a: 'x', planted: 'p' }, 'PARITY-MISSING de planted'],
  ['src/ui/base/controls/planted/Planted.tsx', '/** A planted component. */\nexport function Planted() {\n  return <div />;\n}\n',
    'src/ui/base/controls/planted/Planted.tsx: [react-structure/unit-test]'],
];
const CHECKS = ['ui-linkage-check', 'ui-locale-check', 'react-structure'];

function write(top, layout) {
  const base = layout === 'app' ? 'app/' : '';
  for (const [rel, content] of Object.entries(appFiles())) put(top, base + rel, content);
  put(top, '.claude/ui-locale.json', { localeDir: 'locales' });
  put(top, '.claude/ui-linkage.json', { components: ['src'] });
  if (layout === 'app') put(top, '.claude/project-layout.json', { appRoot: 'app' });
}

function sh(cwd, command) {
  const r = cp.spawnSync('sh', ['-c', command], { cwd, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

// { name: {status, out} }: layer-checks.sh, and each command it runs, whose lines it shows only for a failing check.
function results(top) {
  const list = sh(top, 'node .claude/tooling/layer-roles.cjs local-checks --project .');
  eq(`UI-RCT-69 the local checks of ${path.basename(top)} can be listed`, 0, list.status);
  const all = { 'layer-checks': sh(top, 'sh .claude/tooling/layer-checks.sh') };
  for (const line of list.out.split(/\r?\n/).filter(Boolean)) {
    const [name, command] = line.split('\t');
    all[name] = sh(top, command);
  }
  return all;
}

function equalRuns(when, root, app) {
  const a = results(root);
  const b = results(app);
  eq(`UI-RCT-69 ${when}: the same checks in both layouts`, Object.keys(a).join(','), Object.keys(b).join(','));
  eq(`UI-RCT-69 ${when}: the local checks of the selected layers`, ['layer-checks', ...CHECKS].sort().join(','), Object.keys(a).sort().join(','));
  for (const name of Object.keys(a)) {
    const other = b[name] || { status: null, out: '' };
    eq(`UI-RCT-69 ${when}: ${name} prints equal lines`, a[name].out, other.out);
    eq(`UI-RCT-69 ${when}: ${name} exits with an equal code`, a[name].status, other.status);
  }
  return a;
}

function compare(root, app) {
  const before = equalRuns('as delivered', root, app);
  for (const [name, r] of Object.entries(before)) eq(`UI-RCT-69 ${name} passes on the fixture (${r.out.trim()})`, 0, r.status);
  for (const [dir, base] of [[root, ''], [app, 'app/']]) for (const [rel, content] of PLANTED) put(dir, base + rel, content);
  const after = equalRuns('with the planted violations', root, app);
  for (const name of CHECKS) eq(`UI-RCT-69 ${name} fails on its planted violation`, 1, (after[name] || {}).status);
  for (const [, , line] of PLANTED) {
    check(`UI-RCT-69 the planted violation [${line}] is reported`, after['layer-checks'].out.includes(line), after['layer-checks'].out);
  }
}

const [mode, ...args] = process.argv.slice(2);
if (mode === 'write') {
  write(args[0], args[1]);
  finish(`the React application of the ${args[1]} layout is written`);
} else if (mode === 'compare') {
  compare(args[0], args[1]);
  finish('the local checks of a React consumer pass in the repository root and in app/, and report the planted violations in both');
} else {
  process.stderr.write('usage: react-e2e.cjs write <dir> root|app | compare <root dir> <app dir>\n');
  process.exit(2);
}
