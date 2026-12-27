// tests/lib/ui-format-cases.cjs — the cases of tests/ui-format.test.sh (facts UI-FMT-1, UI-FMT-2, UI-FMT-10): the shared Prettier
// config of stack/ui and the .prettierignore template, read as a module and as text, the template also evaluated with the
// gitignore rules Prettier applies (the last matching pattern wins, and nothing below an ignored directory comes back). Node core only.

'use strict';

const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');

const ROOT = path.join(__dirname, '..', '..');
const TOOLING = path.join(ROOT, 'stack', 'ui', 'tooling');

// ---- UI-FMT-1: the shared config ------------------------------------------------------------------------------------
const config = require(path.join(TOOLING, 'prettier.config.cjs'));
eq('UI-FMT-1 the print width is 120', 120, config.printWidth);
eq('UI-FMT-1 strings are single-quoted', true, config.singleQuote);
eq('UI-FMT-1 nothing else is set at the top level: every other option is the Prettier default', 'overrides printWidth singleQuote', Object.keys(config).sort().join(' '));
// UI-LAY-13, UI-ANG-80: the overrides are those of the vendored layers, and the config itself names no framework.
eq('UI-ANG-80 the angular layer declares its Prettier overrides module', 'tooling/ui-angular-prettier.cjs', JSON.parse(fs.readFileSync(path.join(ROOT, 'stack', 'angular', 'layer.json'), 'utf8')).prettierOverrides);
eq('UI-ANG-80 UI-FMT-1 the module of the angular layer exports exactly one entry: src templates with the angular parser and no other option', JSON.stringify([{ files: '**/src/**/*.html', options: { parser: 'angular' } }]), JSON.stringify(require(path.join(ROOT, 'stack', 'angular', 'tooling', 'ui-angular-prettier.cjs'))));
eq('UI-LAY-13 UI-FMT-1 in the source tree the shared config collects that entry', JSON.stringify([{ files: '**/src/**/*.html', options: { parser: 'angular' } }]), JSON.stringify(config.overrides));
check('UI-FMT-1 the code of the shared config holds no override of its own and names no framework', !/angular|react|parser/i.test(fs.readFileSync(path.join(TOOLING, 'prettier.config.cjs'), 'utf8').replace(/^\s*\/\/.*$/gm, '')));

// ---- UI-LAY-12, UI-LAY-13, UI-LAY-14: the collection, in a vendored copy with layers of its own ---------------------------
// Only `.claude/` files: the shared layer as vendored, and the layers the case names beside it.
function vendored(layers) {
  const root = tmp('ui-format-vendored');
  const ui = path.join(root, '.claude', 'stack', 'ui', 'tooling');
  fs.mkdirSync(ui, { recursive: true });
  for (const f of fs.readdirSync(TOOLING)) if (f.endsWith('.cjs')) fs.copyFileSync(path.join(TOOLING, f), path.join(ui, f));
  for (const [rel, content] of Object.entries(layers)) put(root, `.claude/stack/${rel}`, content);
  return root;
}
// Loaded in a process of its own, started elsewhere: the layers are found from the file, never from the current directory.
function load(root) {
  const file = path.join(root, '.claude', 'stack', 'ui', 'tooling', 'prettier.config.cjs');
  const r = cp.spawnSync(process.execPath, ['-e', 'try { process.stdout.write(JSON.stringify(require(process.argv[1]).overrides)); } catch (e) { process.stderr.write(e.message); process.exit(1); }', file], { cwd: tmp('ui-format-elsewhere'), encoding: 'utf8' });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
const manifest = (value) => JSON.stringify({ prettierOverrides: value });
const moduleOf = (entries) => `module.exports = ${JSON.stringify(entries)};\n`;
{
  const one = (files, parser) => ({ files, options: { parser } });
  const root = vendored({
    'ui/layer.json': manifest('own.cjs'), 'ui/own.cjs': moduleOf([one('u', 'u')]),
    'zeta/layer.json': manifest('z.cjs'), 'zeta/z.cjs': moduleOf([one(['z1', 'z2'], 'z'), one('z3', 'z')]),
    'alpha/layer.json': manifest('tooling/a.cjs'), 'alpha/tooling/a.cjs': moduleOf([one('a', 'a')]),
    'Beta/layer.json': manifest('b.cjs'), 'Beta/b.cjs': moduleOf([one('b', 'b')]),
    'keyless/layer.json': '{"requires": ["stack/ui"]}', 'bare/notes.md': 'no manifest here\n',
  });
  const r = load(root);
  eq('UI-LAY-13 the overrides of all declaring layers, its own included, joined in byte order of the layer name, each in its own order; a layer without the key or without layer.json adds none', JSON.stringify([one('b', 'b'), one('a', 'a'), one('u', 'u'), one(['z1', 'z2'], 'z'), one('z3', 'z')]), r.out);
  eq('UI-LAY-13 no layer beside stack/ui declaring the key gives no override', '[]', load(vendored({})).out);
}
for (const [what, files, cause] of [
  ['layer.json that is not JSON', { 'x/layer.json': '{' }, 'not valid JSON'],
  ['layer.json that is not an object', { 'x/layer.json': '[]' }, 'must be a JSON object'],
  ['an empty path', { 'x/layer.json': manifest('') }, 'must be a path inside the layer'],
  ['a value that is no string', { 'x/layer.json': manifest(['a.cjs']) }, 'must be a path inside the layer'],
  ['an absolute path', { 'x/layer.json': manifest('/a.cjs') }, 'must be a path inside the layer'],
  ['a path that leaves the layer', { 'x/layer.json': manifest('../a.cjs') }, 'must be a path inside the layer'],
  ['a backslash separator', { 'x/layer.json': manifest('tooling\\a.cjs') }, 'must be a path inside the layer'],
  ['a path that names no file', { 'x/layer.json': manifest('gone.cjs') }, 'names no file: gone.cjs'],
  ['a module that throws while loading', { 'x/layer.json': manifest('m.cjs'), 'x/m.cjs': "throw new Error('boom here');\n" }, 'cannot be loaded: boom here'],
  ['an export that is no array', { 'x/layer.json': manifest('m.cjs'), 'x/m.cjs': moduleOf({ files: 'a', options: {} }) }, 'must export an array'],
  ['an entry that is no object', { 'x/layer.json': manifest('m.cjs'), 'x/m.cjs': moduleOf([null]) }, 'must export an array'],
  ['an entry without files', { 'x/layer.json': manifest('m.cjs'), 'x/m.cjs': moduleOf([{ options: {} }]) }, 'must export an array'],
  ['an empty files string', { 'x/layer.json': manifest('m.cjs'), 'x/m.cjs': moduleOf([{ files: '', options: {} }]) }, 'must export an array'],
  ['an empty files array', { 'x/layer.json': manifest('m.cjs'), 'x/m.cjs': moduleOf([{ files: [], options: {} }]) }, 'must export an array'],
  ['a files array with an empty string', { 'x/layer.json': manifest('m.cjs'), 'x/m.cjs': moduleOf([{ files: ['a', ''], options: {} }]) }, 'must export an array'],
  ['an entry without options', { 'x/layer.json': manifest('m.cjs'), 'x/m.cjs': moduleOf([{ files: 'a' }]) }, 'must export an array'],
  ['options that are an array', { 'x/layer.json': manifest('m.cjs'), 'x/m.cjs': moduleOf([{ files: 'a', options: [] }]) }, 'must export an array'],
]) {
  const r = load(vendored(files));
  check(`UI-LAY-14 ${what}: loading the shared config throws one message naming the layer and the cause`, r.status === 1 && r.err.startsWith('stack/x: ') && r.err.includes(cause) && !r.err.includes('\n'), `${r.status} ${r.out} ${r.err}`);
}

for (const layer of ['ui-web', 'ui-react-native']) {
  eq(`UI-FMT-1 the layer ${layer} carries no copy of the config`, '', fs.readdirSync(path.join(ROOT, 'stack', layer, 'tooling')).filter((f) => /prettier/i.test(f)).join(' '));
}

// ---- UI-FMT-2: the .prettierignore template -----------------------------------------------------------------------------
const lines = fs.readFileSync(path.join(TOOLING, 'prettierignore.txt'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'));
for (const entry of ['*.inline.css', 'tokens.ts', 'design/*', '!design/style/', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', '.claude/', 'node_modules/', 'dist/', 'coverage/']) {
  check(`UI-FMT-2 the template lists ${entry}`, lines.includes(entry), lines.join(' '));
}
check('UI-FMT-2 the style layer stays formatted: the style directory is taken back after the line that ignores the design directory', lines.indexOf('design/*') >= 0 && lines.indexOf('!design/style/') > lines.indexOf('design/*'));

// ---- UI-FMT-10: the design subfolder of an entity: only its stylesheet is formatted ----------------------------------------------
for (const entry of ['src/**/design/*', '!src/**/design/*.css', '!src/**/design/*.styles.ts', '!src/**/design/*.styles.ios.ts', '!src/**/design/*.styles.android.ts']) {
  check(`UI-FMT-10 the template lists ${entry}`, lines.includes(entry), lines.join(' '));
}
for (const negation of ['!src/**/design/*.css', '!src/**/design/*.styles.ts', '!src/**/design/*.styles.ios.ts', '!src/**/design/*.styles.android.ts']) {
  check(`UI-FMT-10 ${negation} comes after the line that ignores the content of the design subfolder`, lines.indexOf('src/**/design/*') >= 0 && lines.indexOf(negation) > lines.indexOf('src/**/design/*'));
}
check('UI-FMT-10 UI-FMT-2 the generated inline copies are ignored after the negations: the last matching pattern wins, so a copy beside a stylesheet stays ignored', lines.lastIndexOf('*.inline.css') > Math.max(...['!src/**/design/*.css', '!src/**/design/*.styles.ts', '!src/**/design/*.styles.ios.ts', '!src/**/design/*.styles.android.ts'].map((l) => lines.indexOf(l))));

// The gitignore rules, as far as the template uses them: a pattern with a slash (other than a trailing one) is anchored at the root, one
// without matches a name at any depth, a trailing slash matches a directory only, `**/` is any number of directories, `*` a part of a name;
// the last matching pattern decides for a path, and a path below an ignored directory is ignored whatever a later negation says.
function globToRe(body) {
  return body.split('**/').map((part) => part.split('*').map((x) => x.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join('[^/]*')).join('(?:.*/)?');
}
function patternMatches(pattern, rel, isDir) {
  let body = pattern.startsWith('!') ? pattern.slice(1) : pattern;
  const dirOnly = body.endsWith('/');
  if (dirOnly) body = body.slice(0, -1);
  if (dirOnly && !isDir) return false;
  const anchored = body.includes('/');
  const re = new RegExp(anchored ? `^${globToRe(body)}$` : `^(?:.*/)?${globToRe(body)}$`);
  return re.test(rel);
}
function ignored(rel) {
  const segs = rel.split('/');
  for (let i = 1; i <= segs.length; i++) {
    const prefix = segs.slice(0, i).join('/');
    let state = false;
    for (const pattern of lines) if (patternMatches(pattern, prefix, i < segs.length)) state = !pattern.startsWith('!');
    if (state) return true;
  }
  return false;
}
const ENTITY = 'src/ui/base/controls/btn/design';
for (const f of ['btn.json', 'samples/default.html', 'samples/default.sample.tsx', 'baselines/default.png', 'baselines/old/default.png', 'btn.inline.css', 'notes.md', 'btn.ts', 'samples/x.css', 'samples/x.styles.ts']) {
  eq(`UI-FMT-10 the template ignores ${f} in the design subfolder of an entity`, true, ignored(`${ENTITY}/${f}`));
}
for (const f of ['btn.css', 'btn.styles.ts', 'btn.styles.ios.ts', 'btn.styles.android.ts']) {
  eq(`UI-FMT-10 the template keeps the stylesheet ${f} of an entity formatted`, false, ignored(`${ENTITY}/${f}`));
}
for (const rel of ['src/features/shop/screens/home/design/home.css', 'src/features/shop/blocks/promo/design/promo.styles.ts', 'src/app/layouts/main/design/main.styles.android.ts', 'src/ui/blocks/forms/login/design/login.css']) {
  eq(`UI-FMT-10 the stylesheet of a block, a screen or a layout stays formatted (${rel})`, false, ignored(rel));
}
for (const rel of ['src/features/shop/screens/home/design/home.json', 'src/app/layouts/main/design/baselines/a.png', 'src/features/shop/blocks/promo/design/samples/default.sample.tsx', 'src/features/shop/screens/home/design/home.inline.css']) {
  eq(`UI-FMT-10 the rest of the design subfolder is ignored for every level (${rel})`, true, ignored(rel));
}
eq('UI-FMT-10 the frame stylesheet of an entity stays formatted and its inline copy is ignored', 'false true', [ignored(`${ENTITY}/btn.frame.css`), ignored(`${ENTITY}/btn.frame.inline.css`)].join(' '));
eq('UI-FMT-10 a source file of an entity outside its design subfolder is formatted', false, ignored(`src/ui/base/controls/btn/btn.styles.ts`));
eq('UI-FMT-10 a file of the repository-root design directory is still ignored but its style layer', 'true true false', [ignored('design/samples/a.html'), ignored('design/screenshots/DS-A/a.png'), ignored('design/style/a.css')].join(' '));
eq('UI-FMT-10 UI-FMT-2 the generated token constants and inline copies stay ignored in the style layer', 'true true', [ignored('design/style/tokens.ts'), ignored('design/style/a.inline.css')].join(' '));

for (const layer of ['ui-web', 'ui-react-native']) {
  const readme = fs.readFileSync(path.join(ROOT, 'stack', layer, 'README.md'), 'utf8');
  check(`UI-FMT-2 the README of ${layer} shows the one-line root config`, readme.includes("module.exports = require('./.claude/stack/ui/tooling/prettier.config.cjs');"));
  check(`UI-FMT-2 the README of ${layer} says to copy the template to .prettierignore`, readme.includes('.claude/stack/ui/tooling/prettierignore.txt') && readme.includes('`.prettierignore`'));
}

// ---- UI-FMT-8, UI-FMT-9: the role text: the Coder and the Designer format before every commit, formatting is not a finding --------
for (const [layer, job] of [['ui-web', 'ui-web-format'], ['ui-react-native', 'ui-react-native-format']]) {
  const style = fs.readFileSync(path.join(ROOT, 'stack', layer, 'style.md'), 'utf8');
  const index = fs.readFileSync(path.join(ROOT, 'stack', layer, 'index.md'), 'utf8');
  const section = (style.split('<!-- id: format -->')[1] || '').split('<!-- id:')[0];
  check(`UI-FMT-8 the style.md of ${layer} has a format section`, section.trim() !== '');
  check(`UI-FMT-8 ${layer}: the Coder and the Designer run prettier --write on the files they changed before every commit`, /the Coder and the Designer run `prettier --write` on the files they changed/.test(section) && /Before every commit/.test(section), section);
  check(`UI-FMT-8 ${layer}: the Designer's files are named (the style layer)`, /Designer writes/.test(section), section);
  check(`UI-FMT-8 ${layer}: a red format job is fixed by the formatter, never by hand-edited whitespace`, new RegExp(`red \`${job}\` job is fixed by \`prettier --write\``).test(section) && /never by editing whitespace by hand/.test(section), section);
  check(`UI-FMT-9 ${layer}: where the job runs, formatting is not a review finding`, new RegExp(`Where \`${job}\` runs in the project's pipeline, formatting is not a review finding`).test(section), section);
  // The role text sits in the on-demand layer files only: the rows of the index route the roles to style.md#format.
  const rows = index.split('\n').filter((l) => /^\| (coder|designer|reviewer) \| style\.md \|/.test(l));
  for (const role of ['coder', 'designer', 'reviewer']) {
    check(`UI-FMT-8 UI-FMT-9 the ${layer} index routes the ${role} to style.md#format`, rows.some((l) => l.startsWith(`| ${role} |`) && l.includes('style.md#format')), rows.join('\n'));
  }
  // UI-FMT-8: the Designer row names style.md#rules and style.md#format, in the web index and in the React Native index (the row that
  // makes the rule reach the Designer there).
  const designer = rows.filter((l) => l.startsWith('| designer |'));
  eq(`UI-FMT-8 the ${layer} index has exactly one designer row for style.md`, 1, designer.length);
  check(`UI-FMT-8 the ${layer} designer row names style.md#rules and style.md#format`, designer.length === 1 && designer[0].includes('style.md#rules') && designer[0].includes('style.md#format'), designer.join('\n'));
}

finish('the shared Prettier config sets the print width and the quotes, collects the overrides of the vendored layers from its own location and refuses a broken entry naming the layer, the angular layer supplies its parser for src templates, and the .prettierignore template lists the generated and vendored paths and formats the stylesheet of the design subfolder of an entity only');
