// tests/lib/ui-app-root-web-tools-cases.cjs — the cases of tests/ui-app-root-web-tools.test.sh (fact UI-ROOT-8): the shared configurations of the web layer, the
// stylelint config (stack/ui-web/tooling/stylelint.config.cjs) and the Prettier config (stack/ui/tooling/prettier.config.cjs), run by the REAL stylelint and the
// REAL Prettier from a package in `app/` that extends them through `../.claude/...`, started in the repository root and in `app/`. Both runs give the result of
// the same project laid out in the repository root, and that project gives findings, so equal is never equally empty. Node core only; the two tools are the
// things taken from the machine, and their absence is a failure, never a skip (this test runs in the group of the image that carries them).

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');

function copyDir(from, to, filter) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.isFile() && filter(e.name)) fs.copyFileSync(path.join(from, e.name), path.join(to, e.name));
  }
}

// A project with the layers vendored the way a consumer holds them, its application in the repository root or in app/.
function project(kind, files) {
  const top = tmp(`ui-app-root-web-${kind}`);
  const base = kind === 'app' ? 'app/' : '';
  put(top, '.git/HEAD', 'ref: refs/heads/main\n');
  if (kind === 'app') put(top, '.claude/project-layout.json', { appRoot: 'app' });
  copyDir(path.join(repo, 'tooling'), path.join(top, '.claude', 'tooling'), (n) => n === 'project-layout.cjs');
  for (const layer of ['ui', 'ui-web']) copyDir(path.join(repo, 'stack', layer, 'tooling'), path.join(top, '.claude', 'stack', layer, 'tooling'), (n) => n.endsWith('.cjs'));
  // an Angular project: the manifest and the Prettier override module of stack/angular (the shared config collects it)
  copyDir(path.join(repo, 'stack', 'angular'), path.join(top, '.claude', 'stack', 'angular'), (n) => n === 'layer.json');
  copyDir(path.join(repo, 'stack', 'angular', 'tooling'), path.join(top, '.claude', 'stack', 'angular', 'tooling'), (n) => n === 'ui-angular-prettier.cjs');
  for (const [rel, content] of Object.entries(files)) put(top, base + rel, content);
  return { top, app: path.join(top, base === '' ? '.' : 'app'), base };
}

// ---- stylelint --------------------------------------------------------------------------------------------------------------
let stylelintPath = null;
try { stylelintPath = require.resolve('stylelint'); } catch (_) { stylelintPath = null; }
check('UI-ROOT-8 the stylelint package can be loaded (this test runs on the image that carries it and never skips)', stylelintPath !== null, `NODE_PATH=${process.env.NODE_PATH || 'unset'}`);
if (stylelintPath !== null) {
  const files = {
    'design/style/tokens.css': ':root {\n  --color-fg: #000000;\n  --space-2: 8px;\n}\n',
    'src/ui/base/controls/chip/design/chip.json': { level: 'base', id: 'DS-CHIP', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: 'src/ui/base/controls/chip/design/samples/default.html' }], events: [], textSlots: [], styles: ['src/ui/base/controls/chip/design/chip.css'] },
    'src/ui/base/controls/chip/design/samples/default.html': '<!-- sample -->\n',
    // a raw colour in the stylesheet of an entity: a finding of the shipped config
    'src/ui/base/controls/chip/design/chip.css': '@scope ([data-ds="DS-CHIP"], [data-ds^="DS-CHIP@"]) to ([data-ds]) {\n  :scope { color: #fff; margin: var(--space-2); }\n}\n',
    'stylelint.config.cjs': "module.exports = { extends: ['./.claude/stack/ui-web/tooling/stylelint.config.cjs'] };\n",
  };
  // The one-line config of a project in app/ reaches the vendored config of the repository root through ../.claude.
  const lintScript = tmp('ui-app-root-stylelint-run');
  put(lintScript, 'run.cjs', `const stylelint = require(process.argv[2]);
stylelint.lint({ files: JSON.parse(process.argv[4]), configFile: process.argv[3] }).then((r) => {
  const out = r.results.map((f) => ({ source: f.source, warnings: f.warnings.map((w) => w.line + ':' + w.column + ' ' + w.rule) }));
  process.stdout.write(JSON.stringify(out));
}).catch((e) => { process.stderr.write(String(e && e.stack ? e.stack : e)); process.exit(1); });
`);
  const lint = (fx, cwd) => {
    const rel = (p) => path.relative(cwd, path.join(fx.app, p)).split(path.sep).join('/');
    const r = cp.spawnSync(process.execPath, [path.join(lintScript, 'run.cjs'), stylelintPath, rel('stylelint.config.cjs'), JSON.stringify([rel('design/style/*.css'), rel('src/**/*.css')])], { cwd, encoding: 'utf8' });
    if (r.status !== 0) return { error: r.stderr };
    return JSON.parse(r.stdout).map((f) => ({ file: path.relative(fx.app, f.source).split(path.sep).join('/'), warnings: f.warnings })).sort((a, b) => (a.file < b.file ? -1 : 1));
  };
  const reference = project('root', { ...files, 'stylelint.config.cjs': files['stylelint.config.cjs'] });
  const ref = lint(reference, reference.top);
  check('UI-ROOT-8 the reference project loads the shipped config', ref.error === undefined, ref.error);
  const flagged = (ref.error === undefined ? ref : []).filter((f) => f.warnings.length > 0);
  check('UI-ROOT-8 the reference project reports the raw colour, so equal is not empty', flagged.length === 1 && flagged[0].file === 'src/ui/base/controls/chip/design/chip.css', JSON.stringify(ref));
  const app = project('app', { ...files, 'stylelint.config.cjs': "module.exports = { extends: ['../.claude/stack/ui-web/tooling/stylelint.config.cjs'] };\n" });
  for (const [where, cwd] of [['the repository root', app.top], ['app/', app.app]]) {
    const got = lint(app, cwd);
    eq(`UI-ROOT-8 the stylelint config started in ${where}: the findings`, JSON.stringify(ref), JSON.stringify(got));
  }
}

// ---- Prettier -----------------------------------------------------------------------------------------------------------------
const version = cp.spawnSync('prettier', ['--version'], { encoding: 'utf8' });
check('UI-ROOT-8 prettier answers on PATH (this test runs on the image that carries it and never skips)', version.status === 0, `${version.stdout}${version.stderr}${version.error ? version.error.message : ''}`);
if (version.status === 0) {
  const SOURCE_HTML = '@if (x) { <app-a/> }\n';
  const files = {
    'src/app/page.html': SOURCE_HTML,
    'src/app/label.ts': 'export const label = "a";\n',
    'prettier.config.cjs': "module.exports = require('./.claude/stack/ui/tooling/prettier.config.cjs');\n",
  };
  const prettier = (fx, cwd, args) => {
    const rel = (p) => path.relative(cwd, path.join(fx.app, p)).split(path.sep).join('/');
    const r = cp.spawnSync('prettier', args(rel), { cwd, encoding: 'utf8', env: Object.assign({}, process.env, { NO_COLOR: '1', FORCE_COLOR: '0' }) });
    return { status: r.status, stdout: r.stdout };
  };
  const formatted = (fx, cwd) => prettier(fx, cwd, (rel) => [rel('src/app/page.html')]);
  const parser = (fx, cwd) => JSON.parse(prettier(fx, cwd, (rel) => ['--file-info', rel('src/app/page.html')]).stdout).inferredParser;
  const quote = (fx, cwd) => prettier(fx, cwd, (rel) => [rel('src/app/label.ts')]);
  const reference = project('root', files);
  const ref = { formatted: formatted(reference, reference.top), parser: parser(reference, reference.top), quote: quote(reference, reference.top) };
  eq('UI-ROOT-8 the reference project formats an Angular template with the angular parser (the control flow is kept)', 'angular', ref.parser);
  check('UI-ROOT-8 the reference project changes the source, so equal is not empty', ref.formatted.stdout !== SOURCE_HTML && ref.formatted.stdout.includes('@if (x) {'), ref.formatted.stdout);
  eq('UI-ROOT-8 the reference project writes single quotes', "export const label = 'a';\n", ref.quote.stdout);
  const app = project('app', { ...files, 'prettier.config.cjs': "module.exports = require('../.claude/stack/ui/tooling/prettier.config.cjs');\n" });
  for (const [where, cwd] of [['the repository root', app.top], ['app/', app.app]]) {
    eq(`UI-ROOT-8 the Prettier config started in ${where}: the angular parser reaches the template of src`, ref.parser, parser(app, cwd));
    eq(`UI-ROOT-8 the Prettier config started in ${where}: the formatted template`, ref.formatted.stdout, formatted(app, cwd).stdout);
    eq(`UI-ROOT-8 the Prettier config started in ${where}: the formatted script`, ref.quote.stdout, quote(app, cwd).stdout);
  }
}

finish('the shared stylelint and Prettier configurations of the web layer give the result of the project in the repository root when its package lies in app/ and extends them through ../.claude, started in either directory (real stylelint and real Prettier)');
