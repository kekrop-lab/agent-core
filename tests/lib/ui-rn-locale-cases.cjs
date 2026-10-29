// tests/lib/ui-rn-locale-cases.cjs — the cases of tests/ui-rn-locale.test.sh (fact UI-RN-40): a React Native project's
// i18next JSON locales (`namespaced` layout, `t('common:save')`, `_one` / `_other` plural forms) are checked by the
// stack-neutral `stack/ui` script and nothing of stack/ui-react-native; the layer adds no second implementation.
// Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const LOCALE = path.join(repo, 'stack', 'ui', 'tooling', 'ui-locale.cjs');

function project() {
  const root = tmp('ui-rn-locale');
  put(root, '.claude/ui-locale.json', { layout: 'namespaced', localeDir: 'locales', sources: ['src'] });
  put(root, 'src/screens/Home.tsx', "export const Home = () => <Text>{t('common:save')}{t('home:title')}{t('cart:items', { count: 2 })}</Text>;\n");
  put(root, 'locales/en/common.json', { save: 'Save' });
  put(root, 'locales/en/home.json', { title: 'Home' });
  put(root, 'locales/en/cart.json', { items_one: '{{count}} item', items_other: '{{count}} items' });
  put(root, 'locales/de/common.json', { save: 'Speichern' });
  put(root, 'locales/de/home.json', { title: 'Start' });
  put(root, 'locales/de/cart.json', { items_one: '{{count}} Artikel', items_other: '{{count}} Artikel' });
  return root;
}
const check_ = (root) => run(LOCALE, ['--root', root, 'check']);

{
  const root = project();
  const r = check_(root);
  eq('UI-RN-40 i18next namespaced files with namespaced keys and plural forms are clean (output)', 'ui-locale: OK (2 locales, 3 keys)', r.stdout.trim());
  eq('UI-RN-40 and exit 0', 0, r.status);
}
{
  const root = project();
  put(root, 'src/screens/Home.tsx', "export const Home = () => <Text>{t('common:save')}{t('home:subtitle')}</Text>;\n");
  const r = check_(root);
  check('UI-RN-40 a key the code uses and the source locale lacks is MISSING; an unused key and an unused plural group are UNUSED', r.stdout.includes('MISSING home:subtitle src/screens/Home.tsx') && r.stdout.includes('UNUSED home:title') && r.stdout.includes('UNUSED cart:items'), r.stdout);
  eq('UI-RN-40 findings exit 1', 1, r.status);
}
{
  const root = project();
  fs.rmSync(path.join(root, 'locales/de/cart.json'));
  eq('UI-RN-40 a namespace file present for one locale only is a parity finding', 'PARITY-MISSING-NAMESPACE de cart', check_(root).stdout.trim());
}
{
  const root = project();
  put(root, 'locales/de/cart.json', { items_one: '{{count}} Artikel' });
  const r = check_(root);
  check('UI-RN-40 a locale lacking the plural form _other of a group the source has is PARITY-MISSING', /PARITY-MISSING de cart:items/.test(r.stdout), r.stdout);
}
{
  const root = project();
  put(root, 'locales/de/extra.json', { x: 'y' });
  eq('UI-RN-40 a namespace only another locale has is PARITY-EXTRA-NAMESPACE', 'PARITY-EXTRA-NAMESPACE de extra', check_(root).stdout.trim());
}
{
  // The layer adds nothing: no locale file, script or job in it, and its README points at stack/ui.
  const layer = path.join(repo, 'stack', 'ui-react-native');
  const files = fs.readdirSync(layer, { recursive: true }).filter((f) => fs.statSync(path.join(layer, f)).isFile());
  eq('UI-RN-40 the layer ships no locale script, format or job', 0, files.filter((f) => /locale/i.test(f)).length);
  check('UI-RN-40 no source of the layer parses locale files or scans for keys', files.filter((f) => /\.(?:cjs|sh)$/.test(f)).every((f) => !/\bui-locale\b|usagePatterns|sourceLocale|i18next/.test(fs.readFileSync(path.join(layer, f), 'utf8'))));
  const style = fs.readFileSync(path.join(layer, 'style.md'), 'utf8');
  check('UI-RN-40 the layer\'s contract names the stack/ui locale check and the namespaced layout', style.includes('.claude/stack/ui/locale.md') && style.includes('namespaced') && style.includes('_one') && style.includes('_other'));
}

finish('a React Native project\'s i18next namespaced locales are checked by the stack-neutral ui-locale.cjs of stack/ui (missing and unused keys, plural groups, namespace parity), and the layer adds no locale check of its own');
