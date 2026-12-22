// tests/lib/ui-locale-cases.cjs — the cases of tests/ui-locale.test.sh (facts UI-LOC-1..18): the locale
// check of stack/ui, run as a child process against fixture trees. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');

const repo = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(repo, 'stack', 'ui', 'tooling', 'ui-locale.cjs');

function fixture(files) {
  const root = tmp('ui-locale');
  for (const [rel, content] of Object.entries(files)) put(root, rel, typeof content === 'string' ? content : JSON.stringify(content));
  return root;
}
function loc(root, extra) { return run(SCRIPT, ['--root', root, 'check'].concat(extra || [])); }
function lines(r) { return r.stdout.replace(/\n$/, '').split('\n'); }
function cfg(o) { return { '.claude/ui-locale.json': o }; }

// ---- UI-LOC-1: shape of the script and its command line --------------------------------------
const source = fs.readFileSync(SCRIPT, 'utf8');
const requires = [...source.matchAll(/require\('([^']*)'\)/g)].map((m) => m[1]).sort().join(' ');
eq('UI-LOC-1 the script requires Node core, the sibling reader and the sibling that gives the application root only', './ui-linkage.cjs ./ui-root.cjs fs path', requires);
{
  const root = fixture({ 'locales/en.json': { a: 'x' }, 'src/a.ts': "t('a')" });
  const here = run(SCRIPT, ['check'], { cwd: root });
  eq('UI-LOC-1 the default root is the current directory (exit)', 0, here.status);
  eq('UI-LOC-1 the default root is the current directory (line)', 'ui-locale: OK (1 locales, 1 keys)', here.stdout.trim());
  const none = run(SCRIPT, ['--root', root]);
  eq('UI-LOC-1 a missing command is a usage error', 2, none.status);
  eq('UI-LOC-1 an unknown command is a usage error', 2, run(SCRIPT, ['--root', root, 'fix']).status);
  eq('UI-LOC-1 an unknown option is a usage error', 2, run(SCRIPT, ['--root', root, 'check', '--fix']).status);
  eq('UI-LOC-1 a missing root is a usage error', 2, run(SCRIPT, ['--root', path.join(root, 'nope'), 'check']).status);
  eq('UI-LOC-1 two commands are a usage error', 2, run(SCRIPT, ['--root', root, 'check', 'check']).status);
}

// ---- UI-LOC-2: the config --------------------------------------------------------------------
{
  const dflt = fixture({ 'locales/en.json': { a: 'x' }, 'src/a.ts': "t('a')" });
  eq('UI-LOC-2 an absent config means the defaults', 0, loc(dflt).status);
  const custom = fixture(Object.assign(cfg({ localeDir: 'i18n', sourceLocale: 'de', sources: ['app'], usagePatterns: ['tr\\("([^"]+)"\\)'], dynamicPrefixes: ['dyn.'] }), {
    'i18n/de.json': { a: 'x', 'dyn.k': 'y' }, 'app/a.ts': 'tr("a") t("ignored")',
  }));
  const r = loc(custom);
  eq('UI-LOC-2 all five keys are read (exit)', 0, r.status);
  eq('UI-LOC-2 all five keys are read (line)', 'ui-locale: OK (1 locales, 2 keys)', r.stdout.trim());
  const bad = [
    ['unknown key', { nope: 1 }, 'nope'],
    ['localeDir number', { localeDir: 3 }, 'localeDir'],
    ['localeDir outside', { localeDir: '../x' }, 'localeDir'],
    ['sourceLocale empty', { sourceLocale: '' }, 'sourceLocale'],
    ['sourceLocale path', { sourceLocale: 'a/b' }, 'sourceLocale'],
    ['sources string', { sources: 'src' }, 'sources'],
    ['sources entry', { sources: [3] }, 'sources'],
    ['usagePatterns string', { usagePatterns: 't' }, 'usagePatterns'],
    ['usagePatterns no group', { usagePatterns: ['abc'] }, 'usagePatterns'],
    ['usagePatterns two groups', { usagePatterns: ['(a)(b)'] }, 'usagePatterns'],
    ['usagePatterns invalid', { usagePatterns: ['(['] }, 'usagePatterns'],
    ['dynamicPrefixes number', { dynamicPrefixes: [1] }, 'dynamicPrefixes'],
    ['layout other', { layout: 'tree' }, 'layout'],
    ['defaultNamespace colon', { defaultNamespace: 'a:b' }, 'defaultNamespace'],
    ['defaultNamespace type', { defaultNamespace: 3 }, 'defaultNamespace'],
  ];
  for (const [label, conf, key] of bad) {
    const r2 = loc(fixture(cfg(conf)));
    eq(`UI-LOC-2 ${label} exits 2`, 2, r2.status);
    check(`UI-LOC-2 ${label} names the key`, r2.stderr.includes(`"${key}"`), r2.stderr);
    eq(`UI-LOC-2 ${label} prints one line`, 1, r2.stderr.trim().split('\n').length);
  }
  const broken = loc(fixture({ '.claude/ui-locale.json': '{ nope' }));
  eq('UI-LOC-2 an unreadable config exits 2', 2, broken.status);
  eq('UI-LOC-2 a config that is not an object exits 2', 2, loc(fixture({ '.claude/ui-locale.json': '[]' })).status);
}

// ---- UI-LOC-3, UI-LOC-10: locale files and malformed files ---------------------------------------
{
  const ok = fixture({ 'locales/en.json': { a: { b: 'x', c: { d: 'y' } }, e: '' }, 'locales/notes.txt': 'x', 'locales/sub/de.json': '[]', 'src/a.ts': "t('a.b') t('a.c.d') t('e')" });
  const r = loc(ok);
  eq('UI-LOC-3 nested keys are dot-joined, a directory and a non-JSON file are ignored (line)', 'ui-locale: OK (1 locales, 3 keys)', r.stdout.trim());
  const cases = {
    'not JSON': '{ nope',
    'array top level': '[]',
    'null top level': 'null',
    'number leaf': '{"a": 1}',
    'array leaf': '{"a": ["x"]}',
    'boolean leaf': '{"a": true}',
    'null leaf': '{"a": null}',
    'nested and flat twice': '{"a": {"b": "x"}, "a.b": "y"}',
  };
  for (const [label, content] of Object.entries(cases)) {
    const root = fixture({ 'locales/en.json': { x: 'y' }, 'locales/de.json': content, 'src/a.ts': "t('zzz')" });
    const r2 = loc(root);
    eq(`UI-LOC-3 ${label} is malformed (exit)`, 1, r2.status);
    check(`UI-LOC-10 ${label}: only MALFORMED lines, the file relative to the root`, /^MALFORMED locales\/de\.json: .+/.test(r2.stdout) && lines(r2).length === 1, r2.stdout);
  }
  const two = loc(fixture({ 'locales/en.json': '{', 'locales/de.json': '[]', 'src/a.ts': "t('zzz')" }));
  eq('UI-LOC-10 several malformed files are all listed in byte order', 'MALFORMED locales/de.json: the top level is not an object\nMALFORMED locales/en.json: not valid JSON: ' + lines(two)[1].split('not valid JSON: ')[1], two.stdout.trim());
  const bom = loc(fixture({ 'locales/en.json': '﻿{"a":"x"}', 'src/a.ts': "t('a')" }));
  eq('UI-LOC-3 a byte order mark is accepted', 0, bom.status);
}

// ---- UI-LOC-4, UI-LOC-5: key usage ----------------------------------------------------------------
{
  const uses = [
    ['t double quote', 't("k.one")'], ['t single quote', "t('k.one')"], ['$t', "$t('k.one')"], ['member t', 'this.i18n.t("k.one")'],
    ['t with options', 't("k.one", { n: 1 })'], ['t with spaces', 't(  "k.one"  )'],
    ['pipe double', '{{ "k.one" | translate }}'], ['pipe single', `<p [title]="'k.one' | translate"></p>`], ['pipe no spaces', "'k.one'|translate"],
  ];
  for (const [label, text] of uses) {
    const r = loc(fixture({ 'locales/en.json': { k: { one: 'x' } }, 'src/a.html': text }));
    eq(`UI-LOC-4 ${label} is a use`, 'ui-locale: OK (1 locales, 1 keys)', r.stdout.trim());
  }
  const unseen = ['t(a)', 't("a" + b)', 't(`a`)', 't(`a${b}`)', 'format("k.one")', 'split("k.one")', 'x.t2("k.one")', 'translate("k.one")', '"k.one" | other'];
  for (const text of unseen) {
    const r = loc(fixture({ 'locales/en.json': { k: { one: 'x' } }, 'src/a.ts': text }));
    eq(`UI-LOC-4 ${JSON.stringify(text)} is not seen as a use`, 'UNUSED k.one', r.stdout.trim());
  }
  const dyn = loc(fixture(Object.assign(cfg({ dynamicPrefixes: ['status.'] }), { 'locales/en.json': { status: { a: 'x', b: 'y' }, other: 'z' }, 'src/a.ts': "t('other')" })));
  eq('UI-LOC-4 a dynamic prefix covers the keys built at run time', 'ui-locale: OK (1 locales, 3 keys)', dyn.stdout.trim());
}
{
  const files = {
    'locales/en.json': { used: 'x' },
    'src/a.ts': "t('used')", 'src/a.tsx': "t('m.tsx')", 'src/a.js': "t('m.js')", 'src/a.jsx': "t('m.jsx')", 'src/a.html': "'m.html' | translate",
    'src/a.md': "t('skipped.md')", 'src/a.spec.ts': "t('skipped.spec')", 'src/a.test.js': "t('skipped.test')",
    'src/node_modules/x/i.js': "t('skipped.nm')", 'src/.hidden/i.js': "t('skipped.dot')", 'src/locales-copy/readme.txt': "t('skipped.txt')",
  };
  const r = loc(fixture(files));
  eq('UI-LOC-5 the five extensions are read, the skip rules apply', 'MISSING m.html src/a.html\nMISSING m.js src/a.js\nMISSING m.jsx src/a.jsx\nMISSING m.tsx src/a.tsx', r.stdout.trim());
  const inLocale = loc(fixture(Object.assign(cfg({ sources: ['.'] }), { 'locales/en.json': { used: 'x' }, 'locales/readme.ts': "t('skipped.locale')", 'a.ts': "t('used')" })));
  eq('UI-LOC-5 the files of the locale directory are not scanned', 'ui-locale: OK (1 locales, 1 keys)', inLocale.stdout.trim());
  eq('UI-LOC-5 an absent sources directory is empty', 'UNUSED used', loc(fixture(Object.assign(cfg({ sources: ['nowhere'] }), { 'locales/en.json': { used: 'x' } }))).stdout.trim());
  const sorted = loc(fixture({ 'locales/en.json': { a: 'x' }, 'src/b.ts': "t('n.k')", 'src/a.ts': "t('n.k')", 'src/Z.ts': "t('n.k')" }));
  eq('UI-LOC-6 the first file in byte order is named and a key is reported once', 'MISSING n.k src/Z.ts\nUNUSED a', sorted.stdout.trim());
}

// ---- UI-LOC-2, UI-LOC-5: a file entry of sources -----------------------------------------------------
{
  const files = Object.assign(cfg({ sources: ['app', 'shared/keys.ts'] }), {
    'locales/en.json': { a: 'x', fromFile: 'y', sibling: 'z' }, 'app/a.ts': "t('a')",
    'shared/keys.ts': "t('fromFile')", 'shared/other.ts': "t('sibling')",
  });
  const r = loc(fixture(files));
  eq('UI-LOC-5 a file entry is read, its neighbours are not (line)', 'UNUSED sibling', r.stdout.trim());
  eq('UI-LOC-5 a file entry is read (exit)', 1, r.status);
  const twice = loc(fixture(Object.assign(cfg({ sources: ['src', 'src/a.ts', './src/a.ts'] }), { 'locales/en.json': { a: 'x' }, 'src/a.ts': "t('gone')" })));
  eq('UI-LOC-5 a file named and inside a named directory is read once', 'MISSING gone src/a.ts\nUNUSED a', twice.stdout.trim());
  const skipped = loc(fixture(Object.assign(cfg({ sources: ['node_modules/p/k.js', '.gen/k.ts'] }), {
    'locales/en.json': { a: 'x', b: 'y' }, 'node_modules/p/k.js': "t('a')", '.gen/k.ts': "t('b')",
  })));
  eq('UI-LOC-5 a file named inside a directory the walk skips is read', 'ui-locale: OK (1 locales, 2 keys)', skipped.stdout.trim());
  for (const [label, entry, locales] of [
    ['another extension', 'src/k.json', { a: 'x' }],
    ['no extension', 'src/keys', { a: 'x' }],
    ['a spec file', 'src/k.spec.ts', { a: 'x' }],
    ['a test file', 'src/k.test.js', { a: 'x' }],
    ['a file of localeDir', 'locales/k.ts', { a: 'x' }],
    ['a file excluded beside a malformed locale file', 'src/k.spec.ts', '{ nope'],
  ]) {
    const x = loc(fixture(Object.assign(cfg({ sources: ['src', entry] }), { 'locales/en.json': locales, [entry]: "t('a')" })));
    eq(`UI-LOC-5 ${label} named in sources is a usage error (exit)`, 2, x.status);
    eq(`UI-LOC-5 ${label} named in sources prints nothing on stdout`, '', x.stdout);
    check(`UI-LOC-2 ${label}: one message naming the key and the entry`, x.stderr.trim().split('\n').length === 1 && x.stderr.includes('"sources"') && x.stderr.includes(JSON.stringify(entry)), x.stderr);
  }
}

// ---- UI-LOC-5: a file entry below an application root other than the repository root -----------------
{
  const top = fixture({
    '.claude/project-layout.json': { appRoot: 'app' }, '.claude/ui-locale.json': { sources: ['keys.ts'] },
    'app/locales/en.json': { a: 'x' }, 'app/keys.ts': "t('a')",
  });
  fs.mkdirSync(path.join(top, '.git'));
  for (const dir of [top, path.join(top, 'app')]) {
    const r = loc(dir);
    eq(`UI-LOC-5 a file entry is relative to the application root, started in ${dir === top ? 'the repository root' : 'it'}`, 'ui-locale: OK (1 locales, 1 keys)', r.stdout.trim() + r.stderr.trim());
  }
}

// ---- UI-LOC-2, UI-LOC-4, UI-LOC-5: the recipe of locale.md for keys held in constants, run as printed ------
{
  const doc = fs.readFileSync(path.join(repo, 'stack', 'ui', 'locale.md'), 'utf8').replace(/\r\n/g, '\n');
  const section = doc.split('<!-- id: constant-keys -->')[1] || '';
  const printed = (/```json\n([\s\S]*?)```/.exec(section) || [])[1] || '';
  check('UI-LOC-4 locale.md prints a configuration for keys held in constants', printed !== '');
  const tree = {
    'locales/en.json': { title: 'x', 'errors.notFound': 'x', 'errors.denied': 'x', 'status.open': 'x', 'plan.free': 'x', 'errors.neverNamed': 'x' },
    'src/keys.ts': "export const ERRORS = { notFound: 'errors.notFound', denied: \"errors.denied\" };\nexport const STATUS = ['status.open'];",
    'src/view.ts': "t('title'); t(ERRORS.notFound); t(`plan.${id}`);",
  };
  const r = loc(fixture(Object.assign({ '.claude/ui-locale.json': printed }, tree)));
  eq('UI-LOC-4 the recipe: no false UNUSED, and a really unused key is still reported', 'UNUSED errors.neverNamed', r.stdout.trim() + r.stderr.trim());
  const gone = loc(fixture(Object.assign({ '.claude/ui-locale.json': printed }, tree, { 'src/gone.ts': "const K = 'errors.gone'; t('other.gone');" })));
  eq('UI-LOC-4 the recipe keeps the default shapes and reports a constant with no key', 'MISSING errors.gone src/gone.ts\nMISSING other.gone src/gone.ts\nUNUSED errors.neverNamed', gone.stdout.trim());
}

// ---- UI-LOC-6, UI-LOC-7, UI-LOC-8, UI-LOC-9: findings ----------------------------------------------
{
  const branch = loc(fixture({ 'locales/en.json': { a: { b: 'x' } }, 'src/a.ts': "t('a') t('a.b')" }));
  eq('UI-LOC-6 a used key naming a branch is missing', 'MISSING a src/a.ts', branch.stdout.trim());
  const plural = loc(fixture({
    'locales/en.json': { items_one: '1', items_other: 'n', 'k.count_zero': 'z', 'k.count_other': 'n' },
    'locales/ru.json': { items_one: '1', items_few: 'f', items_many: 'm', items_other: 'o', 'k.count_other': 'n' },
    'src/a.ts': "t('items') t('k.count')",
  }));
  eq('UI-LOC-8 plural forms fold into one base key, so different plural sets agree', 'ui-locale: OK (2 locales, 2 keys)', plural.stdout.trim());
  const direct = loc(fixture({ 'locales/en.json': { items_one: '1', items_other: 'n' }, 'src/a.ts': "t('items_one')" }));
  eq('UI-LOC-7 UI-LOC-8 a use of one form is the use of the whole plural group', 'ui-locale: OK (1 locales, 1 keys)', direct.stdout.trim());
  const ordinary = loc(fixture({
    'locales/en.json': { s: { step_one: '1', step_two: '2' } }, 'locales/de.json': { s: { step_one: '1' } }, 'src/a.ts': "t('s.step_one'); t('s.step_two');",
  }));
  eq('UI-LOC-8 UI-LOC-9 without an _other form step_one and step_two are two ordinary keys: parity names the missing one, nothing is unused', 'PARITY-MISSING de s.step_two', ordinary.stdout.trim());
  const ordinaryUnused = loc(fixture({ 'locales/en.json': { s: { step_one: '1', step_two: '2' } }, 'src/a.ts': "t('s.step_one')" }));
  eq('UI-LOC-7 UI-LOC-8 an ordinary key that looks like a plural form is unused on its own', 'UNUSED s.step_two', ordinaryUnused.stdout.trim());
  const ordinaryMissing = loc(fixture({ 'locales/en.json': { s: { step_one: '1' } }, 'src/a.ts': "t('s.step')" }));
  eq('UI-LOC-6 UI-LOC-8 the name without the ending is no key when there is no _other form', 'MISSING s.step src/a.ts\nUNUSED s.step_one', ordinaryMissing.stdout.trim());
  const noOtherInLocale = loc(fixture({
    'locales/en.json': { items_one: '1', items_other: 'n' }, 'locales/de.json': { items_one: '1' }, 'src/a.ts': "t('items')",
  }));
  eq('UI-LOC-9 a locale with the forms of a base but no _other has ordinary keys and is reported against the group', 'PARITY-EXTRA de items_one\nPARITY-MISSING de items', noOtherInLocale.stdout.trim());
  const plainOther = loc(fixture({ 'locales/en.json': { items_other: 'n' }, 'src/a.ts': "t('items_other')" }));
  eq('UI-LOC-8 a lone _other key is a group of its own, used by its form', 'ui-locale: OK (1 locales, 1 keys)', plainOther.stdout.trim());
  const nsGroup = loc(fixture(Object.assign(cfg({ layout: 'namespaced' }), {
    'locales/en/a.json': { x_one: '1', x_other: 'n' }, 'locales/en/b.json': { x_one: '1', x_two: '2' }, 'src/a.ts': "t('a:x_one') t('b:x_one') t('b:x_two')",
  })));
  eq('UI-LOC-8 the _other form is looked for in the same namespace: b has two ordinary keys', 'ui-locale: OK (1 locales, 3 keys)', nsGroup.stdout.trim());
  const unused = loc(fixture(Object.assign(cfg({ dynamicPrefixes: ['dyn'] }), { 'locales/en.json': { dyn: 'x', dynamic: 'y', 'dyn.a': 'z', plain: 'p', gone: 'g' }, 'src/a.ts': "t('plain')" })));
  eq('UI-LOC-7 a base key outside the dynamic prefixes is UNUSED (a prefix match is "starts with")', 'UNUSED gone', unused.stdout.trim());
  const parity = loc(fixture({
    'locales/en.json': { a: 'x', b: 'y', empty: 'e' },
    'locales/de.json': { a: 'x', extra: 'z', empty: '' },
    'locales/fr.json': { a: 'x', b: 'y', empty: 'e' },
    'src/a.ts': "t('a') t('b') t('empty')",
  }));
  eq('UI-LOC-9 parity by base key, an empty string is a present key, the text is never compared', 'PARITY-EXTRA de extra\nPARITY-MISSING de b', parity.stdout.trim());
  eq('UI-LOC-9 parity exit is 1', 1, parity.status);
  const noSource = loc(fixture({ 'locales/de.json': { a: 'x' } }));
  eq('UI-LOC-9 an absent source locale is an empty catalogue', 'PARITY-EXTRA de a', noSource.stdout.trim());
}

// ---- UI-LOC-11: order, exit codes, the OK line ------------------------------------------------------
{
  const root = fixture({ 'locales/en.json': { b: 'x', a: 'y' }, 'locales/de.json': { c: 'z' }, 'src/a.ts': "t('zz') t('Z')" });
  const r = loc(root);
  eq('UI-LOC-11 findings are sorted by line text in byte order', 'MISSING Z src/a.ts\nMISSING zz src/a.ts\nPARITY-EXTRA de c\nPARITY-MISSING de a\nPARITY-MISSING de b\nUNUSED a\nUNUSED b', r.stdout.trim());
  eq('UI-LOC-11 findings exit 1', 1, r.status);
  const empty = loc(fixture({}));
  eq('UI-LOC-11 an absent locale directory with no usage is clean', 'ui-locale: OK (0 locales, 0 keys)', empty.stdout.trim());
  eq('UI-LOC-11 a clean tree exits 0', 0, empty.status);
  const missingOnly = loc(fixture({ 'src/a.ts': "t('k')" }));
  eq('UI-LOC-11 an absent locale directory with a used key is a finding', 'MISSING k src/a.ts', missingOnly.stdout.trim());
}

// ---- UI-LOC-12: the shipped job -----------------------------------------------------------------------
{
  const text = fs.readFileSync(path.join(repo, 'stack', 'ui', 'ci', 'ui-locale.yml'), 'utf8');
  const doc = yaml.parseFragment(text);
  eq('UI-LOC-12 the fragment defines exactly the job ui-locale-check', 'ui-locale-check', Object.keys(doc).join(' '));
  const job = doc['ui-locale-check'];
  eq('UI-LOC-12 the job is in the verify stage', 'verify', job.stage);
  eq('UI-LOC-12 the job runs check', 'node .claude/stack/ui/tooling/ui-locale.cjs check', job.script[job.script.length - 1]);
  eq('UI-LOC-12 the job needs nothing but Node, on the base image variable', '$AGENT_CORE_BASE_IMAGE', job.image);
  check('UI-LOC-12 the job installs nothing at runtime', job.script.length === 1 && !/apk add/.test(job.script[0]), job.script);
  eq('UI-LOC-12 the job is interruptible', true, job.interruptible);
  check('UI-LOC-12 no rules, no allow_failure, no only/except: blocking on every pipeline', !('rules' in job) && !('allow_failure' in job) && !('only' in job) && !('except' in job), Object.keys(job));
}

// ---- UI-LOC-14, UI-LOC-15, UI-LOC-16, UI-LOC-17: the namespaced layout ----------------------------------
{
  const ns = (extra) => Object.assign(cfg({ layout: 'namespaced' }), extra);
  const base = {
    'locales/en/common.json': { save: 'S', items_one: '1', items_other: 'n' },
    'locales/en/errors.json': { 'form.required': 'r' },
    'locales/en/stray.txt': 'x', 'locales/en/deep/inner.json': '[]', 'locales/stray.json': '[]',
    'locales/de/common.json': { save: 'S', items_one: '1', items_few: 'f', items_other: 'n' },
    'locales/de/errors.json': { 'form.required': 'r' },
  };
  const good = loc(fixture(ns(Object.assign({ 'src/a.ts': "t('common:save') t('common:items') t('errors:form.required')" }, base))));
  eq('UI-LOC-15 locales are directories, a key is <namespace>:<path>, other files are ignored; plurals fold after the colon', 'ui-locale: OK (2 locales, 3 keys)', good.stdout.trim());
  const dflt = loc(fixture(ns({ 'locales/en/translation.json': { hello: 'h' }, 'src/a.ts': "t('hello')" })));
  eq('UI-LOC-16 a key without a colon is in the default namespace', 'ui-locale: OK (1 locales, 1 keys)', dflt.stdout.trim());
  const custom = loc(fixture(Object.assign(cfg({ layout: 'namespaced', defaultNamespace: 'common' }), { 'locales/en/common.json': { hello: 'h' }, 'src/a.ts': "t('hello')" })));
  eq('UI-LOC-14 defaultNamespace names the namespace of a key without one', 'ui-locale: OK (1 locales, 1 keys)', custom.stdout.trim());
  const missing = loc(fixture(ns({ 'locales/en/common.json': { save: 'S' }, 'src/a.ts': "t('common:nope') t('other:save') t('save')" })));
  eq('UI-LOC-16 MISSING and UNUSED work per namespace', 'MISSING common:nope src/a.ts\nMISSING other:save src/a.ts\nMISSING translation:save src/a.ts\nUNUSED common:save', missing.stdout.trim());
  const prefix = loc(fixture(Object.assign(cfg({ layout: 'namespaced', dynamicPrefixes: ['common:status.', 'plain'] }), {
    'locales/en/common.json': { status: { a: 'x' }, other: 'y' }, 'locales/en/translation.json': { plain: 'p', plainer: 'q' }, 'src/a.ts': "t('common:other')",
  })));
  eq('UI-LOC-16 a dynamic prefix is read the same way (a bare one is in the default namespace)', 'ui-locale: OK (1 locales, 4 keys)', prefix.stdout.trim());
  // A file name with a colon cannot exist on Windows, where a developer may run this test.
  if (process.platform !== 'win32') {
    const colon = loc(fixture(ns({ 'locales/en/a:b.json': { k: 'v' } })));
    eq('UI-LOC-15 a namespace name containing a colon is malformed', 'MALFORMED locales/en/a:b.json: the namespace name contains ":"', colon.stdout.trim());
  }
  const parity = loc(fixture(ns({
    'locales/en/common.json': { save: 'S', only_en: 'x' }, 'locales/en/errors.json': { required: 'r' },
    'locales/de/common.json': { save: 'S', only_de: 'x' }, 'locales/de/extra.json': { k: 'v' },
    'src/a.ts': "t('common:save') t('common:only_en') t('errors:required')",
  })));
  eq('UI-LOC-17 a namespace present for one locale only is one finding, its keys are not repeated', 'PARITY-EXTRA de common:only_de\nPARITY-EXTRA-NAMESPACE de extra\nPARITY-MISSING de common:only_en\nPARITY-MISSING-NAMESPACE de errors', parity.stdout.trim());
  eq('UI-LOC-14 the file layout is the default and ignores namespace directories', 'ui-locale: OK (0 locales, 0 keys)', loc(fixture({ 'locales/en/common.json': { k: 'v' } })).stdout.trim());
}

// ---- UI-LOC-18: a dynamicPrefixes entry that covers no key ---------------------------------------------
{
  const dead = loc(fixture(Object.assign(cfg({ dynamicPrefixes: ['gone.', 'live.', 'zzz'] }), { 'locales/en.json': { live: { a: 'x' }, other: 'y' }, 'locales/de.json': { live: { a: 'x' }, other: 'y' }, 'src/a.ts': "t('other')" })));
  eq('UI-LOC-18 an entry covering no key fails with one line per entry, sorted', 'DEAD-PREFIX gone.: covers no key\nDEAD-PREFIX zzz: covers no key', dead.stdout.trim());
  eq('UI-LOC-18 the finding fails the check', 1, dead.status);
  const live = loc(fixture(Object.assign(cfg({ dynamicPrefixes: ['live.'] }), { 'locales/en.json': { live: { a: 'x' } } })));
  eq('UI-LOC-18 an entry covering a key produces no line', 'ui-locale: OK (1 locales, 1 keys)', live.stdout.trim());
  const otherLocale = loc(fixture(Object.assign(cfg({ dynamicPrefixes: ['only.'] }), { 'locales/en.json': { a: 'x' }, 'locales/de.json': { a: 'x', only: { k: 'y' } }, 'src/a.ts': "t('a')" })));
  eq('UI-LOC-18 a key of any locale covers the entry', 'PARITY-EXTRA de only.k', otherLocale.stdout.trim());
  const nsDead = loc(fixture(Object.assign(cfg({ layout: 'namespaced', dynamicPrefixes: ['common:gone.', 'plain', 'nope', 'common:status.'] }), {
    'locales/en/common.json': { status: { a: 'x' }, other: 'y' }, 'locales/en/translation.json': { plain: 'p' }, 'src/a.ts': "t('common:other')",
  })));
  eq('UI-LOC-18 namespaced layout: entries are read per UI-LOC-16 and printed as written', 'DEAD-PREFIX common:gone.: covers no key\nDEAD-PREFIX nope: covers no key', nsDead.stdout.trim());
  const bad = loc(fixture(Object.assign(cfg({ dynamicPrefixes: ['gone.'] }), { 'locales/en.json': { a: 'x' }, 'locales/de.json': '{ nope', 'src/a.ts': "t('a')" })));
  eq('UI-LOC-18 UI-LOC-10 a malformed file silences DEAD-PREFIX', 'MALFORMED locales/de.json', bad.stdout.trim().replace(/: .*/, ''));
  const absent = loc(fixture(cfg({ dynamicPrefixes: ['b.', 'a.'] })));
  eq('UI-LOC-18 an absent localeDir reports every entry', 'DEAD-PREFIX a.: covers no key\nDEAD-PREFIX b.: covers no key', absent.stdout.trim());
  eq('UI-LOC-11 UI-LOC-18 an absent localeDir with empty dynamicPrefixes is the OK line', 'ui-locale: OK (0 locales, 0 keys)', loc(fixture(cfg({ dynamicPrefixes: [] }))).stdout.trim());
}

finish('the locale check reads file and namespaced layouts, finds MISSING / UNUSED / PARITY / MALFORMED in a fixed order, and validates its config');
