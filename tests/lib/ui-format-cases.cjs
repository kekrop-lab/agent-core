// tests/lib/ui-format-cases.cjs — the cases of tests/ui-format.test.sh (facts UI-FMT-1, UI-FMT-2): the shared Prettier
// config of stack/ui and the .prettierignore template, read as a module and as text. Node core only.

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

finish('the shared Prettier config sets the print width, the quotes and the Angular parser for src templates and nothing else, and the .prettierignore template lists the generated and vendored paths');
