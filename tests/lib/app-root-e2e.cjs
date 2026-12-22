// tests/lib/app-root-e2e.cjs — the parts of tests/app-root-e2e.test.sh that need no bootstrap.sh (facts TOOL-ROOT-46, TOOL-ROOT-47):
//   write <dir> root|app    one small web and Angular application, in the repository root or in app/ (named by the layout file)
//                           next to extras/, a folder that is not part of the application and holds violations of its own
//   compare <root> <app>    runs the local checks of the two consumers as delivered (.claude/tooling/layer-checks.sh and the
//                           commands of the layer manifests), requires equal lines and exit codes, then plants the same
//                           violations in both and requires them to be reported in both, and nothing of extras/
// Node core and sh only.

'use strict';

const cp = require('child_process');
const path = require('path');
const { check, eq, put, finish } = require('./ui-assert.cjs');
const { appFiles } = require('./ui-app-root-fixture.cjs');

// Where each planted violation lies below the application root, and the line that reports it.
const PLANTED = [
  ['src/planted.ts', '// implements DS-PLANTED@1\nexport const planted = 1;\n', 'UNKNOWN src/planted.ts: DS-PLANTED@1'],
  ['locales/en.json', { a: 'x', b: 'y', planted: 'p' }, 'PARITY-MISSING de planted'],
  ['src/ui/base/controls/planted/planted.component.ts', "@Component({ selector: 'app-planted' })\nexport class PlantedComponent {}\n",
    'src/ui/base/controls/planted/planted.component.ts: [angular-structure/'],
];
const BESIDE = {
  'extras/src/extras.ts': '// implements DS-EXTRAS@1\nexport const extras = 1;\n',
  'extras/locales/en.json': { extrasKey: 'x' },
  'extras/locales/de.json': {},
  'extras/src/ui/base/controls/extras/extras.component.ts': "@Component({ selector: 'app-extras' })\nexport class ExtrasComponent {}\n",
};

function write(top, layout) {
  const base = layout === 'app' ? 'app/' : '';
  for (const [rel, content] of Object.entries(appFiles())) put(top, base + rel, content);
  put(top, '.claude/ui-locale.json', { localeDir: 'locales' });
  put(top, '.claude/ui-linkage.json', { components: ['src'] });
  if (layout === 'app') {
    for (const [rel, content] of Object.entries(BESIDE)) put(top, rel, content);
    put(top, '.claude/project-layout.json', { appRoot: 'app' });
  }
}

function sh(cwd, command) {
  const r = cp.spawnSync('sh', ['-c', command], { cwd, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

// { name: {status, out} }: layer-checks.sh, and each command it runs, whose lines it shows only for a failing check.
function results(top) {
  const list = sh(top, 'node .claude/tooling/layer-roles.cjs local-checks --project .');
  eq(`TOOL-ROOT-46 the local checks of ${path.basename(top)} can be listed`, 0, list.status);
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
  eq(`TOOL-ROOT-46 ${when}: the same checks in both layouts`, Object.keys(a).join(','), Object.keys(b).join(','));
  for (const name of Object.keys(a)) {
    const other = b[name] || { status: null, out: '' };
    eq(`TOOL-ROOT-46 ${when}: ${name} prints equal lines`, a[name].out, other.out);
    eq(`TOOL-ROOT-46 ${when}: ${name} exits with an equal code`, a[name].status, other.status);
    check(`TOOL-ROOT-46 ${when}: ${name} reports nothing of the folder beside the application`, !/extras/i.test(other.out), other.out);
  }
  return a;
}

function compare(root, app) {
  const before = equalRuns('as delivered', root, app);
  for (const name of ['ui-linkage-check', 'ui-locale-check', 'angular-structure']) {
    check(`TOOL-ROOT-46 ${name} is a local check of the selected layers`, before[name] !== undefined, Object.keys(before).join(','));
  }
  // Every check has a finding already, so "equal" never means "equally empty".
  for (const [name, r] of Object.entries(before)) eq(`TOOL-ROOT-46 ${name} fails on the fixture (${r.out.trim()})`, 1, r.status);
  for (const [, , line] of PLANTED) check(`TOOL-ROOT-46 [${line}] is not reported before it is planted`, !before['layer-checks'].out.includes(line), line);
  for (const [dir, base] of [[root, ''], [app, 'app/']]) for (const [rel, content] of PLANTED) put(dir, base + rel, content);
  const after = equalRuns('with the planted violations', root, app);
  for (const [, , line] of PLANTED) {
    check(`TOOL-ROOT-46 the planted violation [${line}] is reported`, after['layer-checks'].out.includes(line), after['layer-checks'].out);
  }
}

const [mode, ...args] = process.argv.slice(2);
if (mode === 'write') {
  write(args[0], args[1]);
  finish(`the ${args[1]} layout is written`);
} else if (mode === 'compare') {
  compare(args[0], args[1]);
  finish('the local checks give equal findings in the repository root and in app/, the planted violations included');
} else {
  process.stderr.write('usage: app-root-e2e.cjs write <dir> root|app | compare <root dir> <app dir>\n');
  process.exit(2);
}
