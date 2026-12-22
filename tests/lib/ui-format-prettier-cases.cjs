// tests/lib/ui-format-prettier-cases.cjs — the cases of tests/ui-format-prettier.test.sh (facts UI-FMT-1, UI-FMT-2, UI-FMT-4,
// UI-FMT-5, UI-FMT-7, UI-FMT-10, UI-ROOT-36): REAL Prettier, the shared config of stack/ui, the ignore template and the script line of the two format
// jobs, in a fixture project. Node core only; Prettier itself is the one thing taken from the machine.

'use strict';

const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');

const ROOT = path.join(__dirname, '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

// ---- where Prettier is --------------------------------------------------------------------------------------------------
// `prettier` on PATH (the layer image), or UI_FORMAT_PRETTIER = the path of a prettier.cjs, run with node through a wrapper.
const bin = tmp('ui-format-bin');
let pathEnv = process.env.PATH;
if (process.env.UI_FORMAT_PRETTIER) {
  const wrapper = path.join(bin, 'prettier');
  fs.writeFileSync(wrapper, `#!/bin/sh\nexec node "${process.env.UI_FORMAT_PRETTIER.replace(/\\/g, '/')}" "$@"\n`, { mode: 0o755 });
  pathEnv = `${bin}${path.delimiter}${pathEnv}`;
}
function sh(cmd, cwd, env) {
  const r = cp.spawnSync('sh', ['-c', cmd], { cwd, encoding: 'utf8', env: Object.assign({}, process.env, { PATH: pathEnv, NO_COLOR: '1', FORCE_COLOR: '0' }, env) });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
const version = sh('prettier --version', ROOT);
if (version.status !== 0) {
  if (process.env.UI_FORMAT_REQUIRE_PRETTIER === '1') {
    process.stderr.write(`FAIL: UI_FORMAT_REQUIRE_PRETTIER=1 and no prettier answers: ${version.out.trim()}\n`);
    process.exit(1);
  }
  process.stdout.write('SKIP: no prettier on PATH (set UI_FORMAT_PRETTIER to a prettier.cjs, or run on the layer image)\n');
  process.exit(0);
}

// ---- the version is the one of the README tables -------------------------------------------------------------------------------
const tableOf = (layer) => {
  const m = /^\| Prettier \| ([0-9.]+) \|$/m.exec(read('stack', layer, 'README.md'));
  return m ? m[1] : null;
};
eq('UI-FMT-3 the Prettier of the machine is the version of the web README table', tableOf('ui-web'), version.out.trim());
eq('UI-FMT-3 the Prettier of the machine is the version of the React Native README table', tableOf('ui-react-native'), version.out.trim());

// ---- the fixture project: the one-line root config, the shared config and the ignore template, as a consumer holds them ----------
// The vendored layers: the whole tooling of stack/ui (the shared config reads the layers with it) and, for an Angular
// project, the manifest and the override module of stack/angular.
function vendor(root, angular = true) {
  for (const f of fs.readdirSync(path.join(ROOT, 'stack', 'ui', 'tooling'))) {
    if (f.endsWith('.cjs')) put(root, `.claude/stack/ui/tooling/${f}`, read('stack', 'ui', 'tooling', f));
  }
  if (angular) {
    put(root, '.claude/stack/angular/layer.json', read('stack', 'angular', 'layer.json'));
    put(root, '.claude/stack/angular/tooling/ui-angular-prettier.cjs', read('stack', 'angular', 'tooling', 'ui-angular-prettier.cjs'));
  }
}
function project(angular = true) {
  const root = tmp('ui-format-project');
  vendor(root, angular);
  put(root, 'prettier.config.cjs', "module.exports = require('./.claude/stack/ui/tooling/prettier.config.cjs');\n");
  put(root, '.prettierignore', read('stack', 'ui', 'tooling', 'prettierignore.txt'));
  return root;
}

// A line of 130 columns with double quotes: wrapped at 120 and single-quoted.
const TEXT = 'a string that is long enough to push the whole line over the limit of one hundred and thirty columns ok indeed';
// A line between 100 and 120 columns stays whole: it is what tells a width of 120 from the Prettier default of 80 and from 100.
const MID = 'export const mid = "' + 'm'.repeat(90) + '";';
const LONG_TS = `${MID}
export const label = "${TEXT}";
`;
const FORMATTED_TS = `${MID.replace(/"/g, "'")}
export const label =
  '${TEXT}';
`;
check('UI-FMT-1 the long fixture line has at least 130 columns and the mid one between 101 and 120', `export const label = "${TEXT}";`.length >= 130 && MID.length > 100 && MID.length <= 120, String(MID.length));
const FORMATTED_HTML = '@if (x) {\n  <app-a />\n}\n@for (i of items; track i.id) {\n  <li>{{ i }}</li>\n} @empty {\n  <li>none</li>\n}\n';
const SOURCE_HTML = '@if (x) { <app-a/> }\n@for (i of items; track i.id) { <li>{{ i }}</li> } @empty { <li>none</li> }\n';

{
  const root = project();
  put(root, 'src/app/label.ts', LONG_TS);
  put(root, 'src/app/page.html', SOURCE_HTML);
  put(root, 'design/samples/page.html', '<div>\n<p>x</p></div>\n');
  sh('prettier --write src/app/label.ts src/app/page.html', root);
  eq('UI-FMT-1 a 130-column line with double quotes is wrapped at 120 and single-quoted', FORMATTED_TS, fs.readFileSync(path.join(root, 'src/app/label.ts'), 'utf8'));
  eq('UI-FMT-1 an Angular template under src is formatted with the angular parser: the control flow is kept (byte-exact)', FORMATTED_HTML, fs.readFileSync(path.join(root, 'src/app/page.html'), 'utf8'));
  const info = (f) => JSON.parse(sh(`prettier --file-info ${f}`, root).out);
  eq('UI-FMT-1 an HTML file in a nested src directory (a workspace project) gets the angular parser', 'angular', JSON.parse(sh('prettier --file-info libs/ui/src/a.html', root).out).inferredParser);
  eq('UI-FMT-1 an HTML file outside a src directory gets the default HTML parser', 'html', info('docs/page.html').inferredParser);
  eq('UI-FMT-2 the design samples are ignored by the template', true, info('design/samples/page.html').ignored);
}

// ---- UI-LAY-13, UI-ANG-80: the override comes from the layer, wherever Prettier is started ----------------------------------
{
  const root = project();
  put(root, 'src/app/page.html', SOURCE_HTML);
  put(root, 'other/dir/keep.txt', 'x\n');
  const parserFrom = (cwd, file) => JSON.parse(sh(`prettier --file-info ${file}`, cwd).out).inferredParser;
  eq('UI-LAY-13 started in another directory, the template still gets the angular parser', 'angular', parserFrom(path.join(root, 'other', 'dir'), '../../src/app/page.html'));
  const without = project(false);
  put(without, 'src/app/page.html', SOURCE_HTML);
  eq('UI-FMT-1 a project without stack/angular gets no angular parser: Prettier reads its HTML as plain HTML', 'html', parserFrom(without, 'src/app/page.html'));
}

// ---- UI-LAY-14: a broken entry: Prettier cannot load its config, so it formats and checks no file and exits non-zero -----------
{
  const root = project();
  put(root, '.claude/stack/angular/layer.json', '{"prettierOverrides": "tooling/gone.cjs"}');
  const BAD = 'let a = "x"\n';
  put(root, 'src/app/bad.ts', BAD);
  put(root, 'src/app/page.html', SOURCE_HTML);
  for (const flags of ['--write', '--check --ignore-unknown --no-error-on-unmatched-pattern']) {
    const r = sh(`prettier ${flags} "src/**/*"`, root);
    check(`UI-LAY-14 prettier ${flags} exits non-zero on a broken entry`, r.status !== 0, `${r.status} ${r.out}`);
    check(`UI-LAY-14 prettier ${flags} names the layer and the cause`, r.out.includes('stack/angular: layer.json: "prettierOverrides" names no file: tooling/gone.cjs'), r.out);
  }
  eq('UI-LAY-14 no file is written', BAD, fs.readFileSync(path.join(root, 'src/app/bad.ts'), 'utf8'));
  eq('UI-LAY-14 no template is formatted with a default parser in its place', SOURCE_HTML, fs.readFileSync(path.join(root, 'src/app/page.html'), 'utf8'));
}

// ---- UI-FMT-2: what the template keeps out, and what stays in -------------------------------------------------------------------
{
  const root = project();
  const BAD = 'let a = "x"\n';
  put(root, 'design/style/ok.css', 'a {\n  color: red;\n}\n');
  put(root, 'design/style/ok.inline.css', 'a{color:red}\n');
  put(root, 'design/style/tokens.ts', BAD);
  put(root, 'design/palette/DS-A.json', '{"a":1}\n');
  put(root, 'design/screenshots/DS-A/default.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  put(root, 'src/tokens.ts', BAD);
  put(root, 'package-lock.json', '{"a":1}\n');
  const all = sh('prettier --check --ignore-unknown "**/*"', root);
  eq('UI-FMT-2 the generated copies, the design directory but its style layer, and the lock files are not checked (exit)', 0, all.status);
  put(root, 'design/style/bad.css', 'a{color:red}\n');
  const bad = sh('prettier --check --ignore-unknown "**/*"', root);
  eq('UI-FMT-2 a mis-formatted file of the style layer is checked and named', 1, bad.status);
  check('UI-FMT-2 it is the only file named', /\[warn\] design\/style\/bad\.css\n/.test(bad.out) && (bad.out.match(/\[warn\] \S+\.\w+\n/g) || []).length === 1, bad.out);
}

// ---- UI-FMT-10: in the design subfolder of an entity only the stylesheet is formatted ------------------------------------------------
{
  const root = project();
  const BAD_CSS = 'a{color:red}\n';
  const BAD_TS = 'export const a = {flex:1}\n';
  const D = 'src/ui/base/controls/btn/design';
  const SCREEN = 'src/features/shop/screens/home/design';
  put(root, `${D}/btn.css`, BAD_CSS);
  put(root, `${D}/btn.styles.ts`, BAD_TS);
  put(root, `${D}/btn.styles.ios.ts`, BAD_TS);
  put(root, `${D}/btn.styles.android.ts`, BAD_TS);
  put(root, `${SCREEN}/home.css`, BAD_CSS);
  // not formatted, whatever they hold: the passport, the samples, the baselines, the generated copy beside a stylesheet
  put(root, `${D}/btn.json`, '{"a":1}\n');
  put(root, `${D}/btn.inline.css`, BAD_CSS);
  put(root, `${D}/samples/default.sample.tsx`, BAD_TS);
  put(root, `${D}/samples/default.html`, '<div>\n<p>x</p></div>\n');
  put(root, `${D}/baselines/default.png`, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  put(root, `${SCREEN}/home.json`, '{"a":1}\n');
  put(root, 'src/ui/base/controls/btn/btn.ts', BAD_TS);
  const r = sh('prettier --check --ignore-unknown "**/*"', root);
  const named = (r.out.match(/^\[warn\] (\S+\.\w+)$/gm) || []).map((l) => l.slice(7)).sort().join(' ');
  eq('UI-FMT-10 UI-FMT-2 the stylesheets of the design subfolders are checked and named, the passport, the samples, the baselines and the inline copy are not, and a source file beside the design subfolder is', [`${D}/btn.css`, `${D}/btn.styles.android.ts`, `${D}/btn.styles.ios.ts`, `${D}/btn.styles.ts`, 'src/ui/base/controls/btn/btn.ts', `${SCREEN}/home.css`].sort().join(' '), named);
}

// ---- UI-FMT-4, UI-FMT-5, UI-FMT-7: the script line of each format job, run with the defaults of its fragment ---------------------
for (const [layer, fragmentFile, job, hook] of [['ui-web', 'ui-web-format.yml', 'ui-web-format', '.ui-web-format-defaults'], ['ui-react-native', 'ui-rn-format.yml', 'ui-react-native-format', '.ui-react-native-format-defaults']]) {
  const doc = yaml.parseFragment(read('stack', layer, 'ci', fragmentFile));
  const env = {};
  for (const [k, v] of Object.entries(doc[hook].variables)) if (/_INPUT$/.test(k)) env[k] = v;
  eq(`UI-FMT-6 ${job} holds a default for the source glob and the style glob`, 2, Object.keys(env).length);
  const script = doc[job].script.join(' && ');
  const root = project();
  put(root, 'src/app/label.ts', FORMATTED_TS);
  put(root, 'src/app/page.html', FORMATTED_HTML);
  put(root, 'src/assets/logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  put(root, 'design/style/ok.css', 'a {\n  color: red;\n}\n');
  const clean = sh(script, root, env);
  eq(`UI-FMT-4 UI-FMT-5 the ${job} script exits 0 on a formatted tree, a file of a kind Prettier does not know included`, 0, clean.status);
  put(root, 'src/app/bad.ts', 'let a = "x"\n');
  put(root, 'design/style/bad.css', 'a{color:red}\n');
  const red = sh(script, root, env);
  check(`UI-FMT-4 UI-FMT-5 the ${job} script exits non-zero on a mis-formatted file`, red.status !== 0, String(red.status));
  const named = (red.out.match(/^\[warn\] (\S+\.\w+)$/gm) || []).map((l) => l.slice(7)).sort().join(' ');
  eq(`UI-FMT-7 the ${job} output names each unformatted file, and only those`, 'design/style/bad.css src/app/bad.ts', named);
  const scoped = sh(script, root, Object.assign({}, env, { UI_WEB_FORMAT_INPUT: 'web/**/*', UI_RN_FORMAT_INPUT: 'web/**/*' }));
  check(`UI-FMT-6 a source glob set in the hook narrows what ${job} checks: the style layer is still named, src is not`, /design\/style\/bad\.css/.test(scoped.out) && !/src\/app\/bad\.ts/.test(scoped.out), scoped.out);
  const none = sh(script, tmp('ui-format-empty'), env);
  eq(`UI-FMT-4 UI-FMT-5 a project with neither directory yet passes ${job}`, 0, none.status);
}

// ---- UI-ROOT-36: the script of each format job for the application root `app`: the files `prettier` started in app/ would check --------------
// The fragment is rendered for `app` (the marked line stays, with `app/` for the token) and its script runs line by line in one shell, as a
// GitLab job does. The ignore files and the configuration are those of app/; the failing path is named from the repository root.
for (const [layer, fragmentFile, job, hook] of [['ui-web', 'ui-web-format.yml', 'ui-web-format', '.ui-web-format-defaults'], ['ui-react-native', 'ui-rn-format.yml', 'ui-react-native-format', '.ui-react-native-format-defaults']]) {
  const doc = yaml.parseFragment(read('stack', layer, 'ci', fragmentFile), 'app');
  const env = {};
  for (const [k, v] of Object.entries(doc[hook].variables)) if (/_INPUT$/.test(k)) env[k] = v;
  eq(`UI-ROOT-27 ${job} for app: the two defaults start with app/`, JSON.stringify(['app/design/style/**/*', 'app/src/**/*']), JSON.stringify(Object.values(env).sort()));
  const script = doc[job].script.join('\n');
  const app = () => {
    const root = tmp('ui-format-app');
    // The project of a consumer whose application is in app/: the instruction layers stay in the repository root, the configuration and the
    // ignore files are those of the application.
    vendor(root);
    put(root, 'app/prettier.config.cjs', "module.exports = require('../.claude/stack/ui/tooling/prettier.config.cjs');\n");
    put(root, 'app/.prettierignore', 'src/generated/\n');
    put(root, 'app/.gitignore', 'src/local.ts\n');
    put(root, 'app/src/app/label.ts', FORMATTED_TS);
    put(root, 'app/design/style/ok.css', 'a {\n  color: red;\n}\n');
    return root;
  };
  const BAD = 'let a = "x"\n';
  {
    const root = app();
    const clean = sh(script, root, env);
    eq(`UI-ROOT-36 ${job} for app: a formatted tree under app/ passes`, 0, clean.status);
    put(root, 'app/src/generated/out.ts', BAD);
    put(root, 'app/src/local.ts', BAD);
    eq(`UI-ROOT-36 ${job} for app: a file the .prettierignore of app/ lists and one the .gitignore of app/ lists are not checked`, 0, sh(script, root, env).status);
    put(root, 'app/src/app/bad.ts', BAD);
    put(root, 'app/design/style/bad.css', 'a{color:red}\n');
    const red = sh(script, root, env);
    check(`UI-ROOT-36 ${job} for app: an unformatted file below app/ fails the job`, red.status !== 0, String(red.status));
    eq(`UI-ROOT-36 ${job} for app: it is named with its path from the repository root, and the ignored ones are not`, 'app/design/style/bad.css app/src/app/bad.ts', (red.out.match(/^\[warn\] (\S+\.\w+)$/gm) || []).map((l) => l.slice(7)).sort().join(' '));
  }
  {
    // What Prettier started in app/ does with the root's own ignore file: it does not read it, so a file only the root lists is checked.
    const root = app();
    put(root, '.prettierignore', 'app/src/app/rootlisted.ts\n');
    put(root, 'app/src/app/rootlisted.ts', BAD);
    const r = sh(script, root, env);
    check(`UI-ROOT-36 ${job} for app: a file only the .prettierignore of the repository root lists is checked, as for prettier started in app/`, r.status !== 0 && /app\/src\/app\/rootlisted\.ts/.test(r.out), r.out);
  }
  {
    // The configuration is the one Prettier finds from the file upward: app/prettier.config.cjs (single quotes), not a config of the root.
    const root = app();
    put(root, 'prettier.config.cjs', 'module.exports = { singleQuote: false };\n');
    put(root, 'app/src/app/quote.ts', "export const q = 'single';\n");
    const r = sh(script, root, env);
    eq(`UI-ROOT-36 ${job} for app: the configuration of app/ applies to a file below it`, 0, r.status);
    put(root, 'app/src/app/quote.ts', 'export const q = "double";\n');
    check(`UI-ROOT-36 ${job} for app: a double-quoted file fails under the shared config of app/`, sh(script, root, env).status !== 0);
  }
}

finish('real Prettier wraps a 130-column line at 120 and single-quotes it, formats an Angular template byte-exactly, keeps generated files and the design directory out and the style layer in, and the script of each format job exits 0 on a formatted tree and names exactly the unformatted files otherwise');
