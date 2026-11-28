// tests/lib/ui-format-cases.cjs — the cases of tests/ui-format.test.sh (facts UI-FMT-1, UI-FMT-2, UI-FMT-10): the shared Prettier
// config of stack/ui and the .prettierignore template, read as a module and as text, the template also evaluated with the
// gitignore rules Prettier applies (the last matching pattern wins, and nothing below an ignored directory comes back). Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, finish } = require('./ui-assert.cjs');

const ROOT = path.join(__dirname, '..', '..');
const TOOLING = path.join(ROOT, 'stack', 'ui', 'tooling');

// ---- UI-FMT-1: the shared config ------------------------------------------------------------------------------------
const config = require(path.join(TOOLING, 'prettier.config.cjs'));
eq('UI-FMT-1 the print width is 120', 120, config.printWidth);
eq('UI-FMT-1 strings are single-quoted', true, config.singleQuote);
eq('UI-FMT-1 nothing else is set at the top level: every other option is the Prettier default', 'overrides printWidth singleQuote', Object.keys(config).sort().join(' '));
eq('UI-FMT-1 one override, for the HTML files under a src directory, with the Angular parser and no other option', JSON.stringify([{ files: '**/src/**/*.html', options: { parser: 'angular' } }]), JSON.stringify(config.overrides));
check('UI-FMT-1 the config needs no package: it requires nothing', !/require\(/.test(fs.readFileSync(path.join(TOOLING, 'prettier.config.cjs'), 'utf8').replace(/^\s*\/\/.*$/gm, '')));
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

finish('the shared Prettier config sets the print width, the quotes and the Angular parser for src templates and nothing else, and the .prettierignore template lists the generated and vendored paths and formats the stylesheet of the design subfolder of an entity only');
