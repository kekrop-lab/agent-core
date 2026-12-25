// tests/lib/ui-entities-cases.cjs — the cases of tests/ui-entities.test.sh (facts UI-ENT-1..7, UI-STR-15, UI-STR-16,
// UI-STR-17, UI-STP-2): the shared entity discovery of stack/ui/tooling/ui-entities.cjs. Node core only. Every
// fixture is a project in the per-entity layout built in a scratch directory; the old-layout cases build the
// directories of UI-STR-17 and expect the error that names the migration section, never a result with no entity.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(repo, 'stack', 'ui', 'tooling');
const MODULE = path.join(TOOLING, 'ui-entities.cjs');
const LINKAGE = path.join(TOOLING, 'ui-linkage.cjs');
const ent = require(MODULE);

const MIGRATION = 'Migrating from the old layout';

// ---- fixture helpers ---------------------------------------------------------------------------------------------
const lower = (id) => id.toLowerCase();
const BASE = (id) => `src/ui/base/controls/${lower(id)}`;
const BLOCK = (id) => `src/ui/blocks/forms/${lower(id)}`;
const FBLOCK = (id) => `src/features/shop/blocks/${lower(id)}`;
const SCREEN = (name) => `src/features/shop/screens/${name}`;
const LAYOUT = (name) => `src/app/layouts/${name}`;

// Writes the passport of an entity folder with its stylesheet and one sample, returns the passport path.
// `over` replaces or (with undefined) drops keys of the passport.
function palette(root, dir, name, level, id, version, over) {
  put(root, `${dir}/design/${name}.css`, '/* s */');
  put(root, `${dir}/design/samples/default.html`, '<p></p>');
  const doc = {
    level, id, version, sizes: ['regular'], variants: [],
    states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }],
    events: [{ name: 'change', meaning: 'the user changed it' }],
    textSlots: [{ name: 'label', purpose: 'the caption' }],
    styles: [`${dir}/design/${name}.css`],
  };
  if (level === 'block') doc.builtFrom = ['DS-X'];
  for (const [k, v] of Object.entries(over || {})) { if (v === undefined) delete doc[k]; else doc[k] = v; }
  put(root, `${dir}/design/${name}.json`, JSON.stringify(doc, null, 2));
  return `${dir}/design/${name}.json`;
}
const base = (root, id, version, over) => palette(root, BASE(id), lower(id), 'base', id, version, over);
const block = (root, id, version, over) => palette(root, BLOCK(id), lower(id), 'block', id, version, over);
const fblock = (root, id, version, over) => palette(root, FBLOCK(id), lower(id), 'block', id, version, over);

function screen(root, name, over) {
  const dir = SCREEN(name);
  put(root, `${dir}/design/samples/default.html`, '<p></p>');
  const doc = { level: 'screen', route: `/${name}`, layout: 'main', builtFrom: ['DS-X'], states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }] };
  for (const [k, v] of Object.entries(over || {})) { if (v === undefined) delete doc[k]; else doc[k] = v; }
  put(root, `${dir}/design/${name}.json`, JSON.stringify(doc, null, 2));
  return `${dir}/design/${name}.json`;
}
function layout(root, name, over) {
  const dir = LAYOUT(name);
  put(root, `${dir}/design/samples/default.html`, '<p></p>');
  const doc = { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }] };
  for (const [k, v] of Object.entries(over || {})) { if (v === undefined) delete doc[k]; else doc[k] = v; }
  put(root, `${dir}/design/${name}.json`, JSON.stringify(doc, null, 2));
  return `${dir}/design/${name}.json`;
}

const byPath = (r) => new Map(r.entries.map((e) => [e.path, e]));
const codes = (r) => r.problems.map((p) => `${p.code} ${p.path}`);

// ---- UI-ENT-2: the five shapes of a path, applied to a path alone -------------------------------------------------
{
  const shapes = [
    ['src/ui/base/inputs/text-field', 'base', 'inputs'],
    ['src/ui/blocks/forms/login-form', 'block', 'forms'],
    ['src/features/orders/blocks/order-row', 'block', null],
    ['src/features/orders/screens/order-list', 'screen', null],
    ['src/app/layouts/main', 'layout', null],
  ];
  for (const [p, level, group] of shapes) {
    const r = ent.levelOfPath(p);
    eq(`UI-ENT-2 ${p}: level`, level, r.level);
    eq(`UI-ENT-2 ${p}: group`, group, r.group);
  }
  const none = [
    'src/ui/base/inputs', 'src/ui/base/inputs/text-field/sub', 'src/ui/base/text-field', 'src/ui/inputs/text-field',
    'src/ui/screens/x/y', 'src/features/orders/pages/list', 'src/features/orders/components/row', 'src/features/orders/blocks',
    'src/features/orders/screens', 'src/features/orders/screens/a/b', 'src/app/layouts', 'src/app/layouts/main/sub', 'src/app/screens/home',
    'ui/base/inputs/text-field', 'lib/ui/base/inputs/text-field', 'design', 'src', '',
  ];
  for (const p of none) {
    const r = ent.levelOfPath(p);
    check(`UI-ENT-2 [${p}] matches none of the five shapes: no level and no group`, r.level === null && r.group === null, JSON.stringify(r));
  }
  // The `_support` helper folder of a group or a domain, and everything below it, matches no shape.
  const support = [
    'src/ui/base/inputs/_support', 'src/ui/blocks/forms/_support',
    'src/ui/base/inputs/_support/text-helper', 'src/ui/blocks/forms/_support/form-helper',
    'src/ui/base/inputs/_support/text-helper/sub',
  ];
  for (const p of support) {
    const r = ent.levelOfPath(p);
    check(`UI-ENT-2 [${p}] a _support folder of a group or domain is never an entity: no level and no group`, r.level === null && r.group === null, JSON.stringify(r));
  }
  // `_support` where it is not directly in a group or domain folder keeps the shape it has for another reason.
  const kept = [
    ['src/features/orders/blocks/_support', 'block', null],
    ['src/features/orders/screens/_support', 'screen', null],
    ['src/app/layouts/_support', 'layout', null],
    ['src/ui/base/_support/text-field', 'base', '_support'],
    ['src/ui/base/inputs/support', 'base', 'inputs'],
  ];
  for (const [p, level, group] of kept) {
    const r = ent.levelOfPath(p);
    eq(`UI-ENT-2 ${p}: level`, level, r.level);
    eq(`UI-ENT-2 ${p}: group`, group, r.group);
  }
}

// ---- UI-ENT-1, UI-ENT-3: finding the entities, and what an entry holds -------------------------------------------------
{
  const root = tmp('ui-entities-find');
  base(root, 'DS-TEXT', 1);
  base(root, 'DS-BUTTON', 2);
  block(root, 'DS-FORM', 3);
  fblock(root, 'DS-ROW', 1);
  screen(root, 'order-list');
  layout(root, 'main');
  // not entities: the global design folder of the root, a vendored copy, a folder whose passport has another name,
  // and a design folder with no passport at all
  put(root, 'design/design.json', '{ not read }');
  put(root, 'design/tokens/t.css', 'x');
  put(root, 'node_modules/pkg/src/ui/base/controls/ds-vendored/design/ds-vendored.json', '{ not read }');
  put(root, 'src/ui/base/controls/ds-stray/design/other.json', '{ not read }');
  put(root, 'src/ui/base/controls/ds-empty/design/samples/x.html', '<p></p>');
  put(root, '.claude/ui-linkage.json', '{ "components": ["src"] }');
  const r = ent.discover(root);
  eq('UI-ENT-1 UI-ENT-3 the entities are those that hold their own passport, sorted by path in byte order',
    JSON.stringify([
      'src/app/layouts/main', 'src/features/shop/blocks/ds-row', 'src/features/shop/screens/order-list',
      'src/ui/base/controls/ds-button', 'src/ui/base/controls/ds-text', 'src/ui/blocks/forms/ds-form',
    ]),
    JSON.stringify(r.entries.map((e) => e.path)));
  eq('UI-ENT-1 no problem in a clean project', '[]', JSON.stringify(r.problems));
  const m = byPath(r);
  const text = m.get(BASE('DS-TEXT'));
  eq('UI-ENT-3 an entry holds name, level, group, path, passport and data (the passport as written)',
    JSON.stringify({ name: 'ds-text', level: 'base', group: 'controls', path: BASE('DS-TEXT'), passport: `${BASE('DS-TEXT')}/design/ds-text.json`, id: 'DS-TEXT', version: 1 }),
    JSON.stringify({ name: text.name, level: text.level, group: text.group, path: text.path, passport: text.passport, id: text.id, version: text.version }));
  eq('UI-ENT-3 data is the parsed passport', 'DS-TEXT', text.data.id);
  eq('UI-ENT-3 a base element has the resolved states, events, textSlots and styles', JSON.stringify({
    states: [{ name: 'default', sample: `${BASE('DS-TEXT')}/design/samples/default.html` }],
    events: [{ meaning: 'the user changed it', name: 'change' }], textSlots: [{ name: 'label', purpose: 'the caption' }],
    styles: [`${BASE('DS-TEXT')}/design/ds-text.css`],
  }), JSON.stringify({ states: text.states, events: text.events, textSlots: text.textSlots, styles: text.styles }));
  eq('UI-ENT-3 an entity that extends nothing has extends null', null, text.extends);
  eq('UI-ENT-2 UI-ENT-3 a block of the palette has its domain as group', 'forms', m.get(BLOCK('DS-FORM')).group);
  eq('UI-ENT-3 a block has an id', 'DS-FORM', m.get(BLOCK('DS-FORM')).id);
  eq('UI-ENT-2 a block of a feature has no group', null, m.get(FBLOCK('DS-ROW')).group);
  const scr = m.get(SCREEN('order-list'));
  eq('UI-ENT-3 a screen has its level, no group and no id', JSON.stringify(['screen', null, null]), JSON.stringify([scr.level, scr.group, scr.id]));
  eq('UI-ENT-3 a screen has the resolved states and no events', JSON.stringify([[{ name: 'default', sample: `${SCREEN('order-list')}/design/samples/default.html` }], false]),
    JSON.stringify([scr.states, 'events' in scr && scr.events !== undefined]));
  const lay = m.get(LAYOUT('main'));
  eq('UI-ENT-3 a layout has its level, no group, no id and its states', JSON.stringify(['layout', null, null, 1]), JSON.stringify([lay.level, lay.group, lay.id, lay.states.length]));
  check('UI-ENT-1 the module is required and never run: running it prints nothing and exits 0', (() => { const x = run(MODULE, []); return x.status === 0 && x.stdout === '' && x.stderr === ''; })());
  check('UI-ENT-1 Node core only', [...fs.readFileSync(MODULE, 'utf8').matchAll(/require\('([^']+)'\)/g)].every((x) => ['fs', 'path'].includes(x[1])));
  // no configuration key lists where the entities lie: a linkage config with unrelated keys changes nothing, and
  // the same entities are found from a second project root
  const again = ent.discover(root);
  eq('UI-ENT-1 equal trees give equal entries', JSON.stringify(r.entries), JSON.stringify(again.entries));
}

// ---- UI-ENT-3: extends is the path of the extended entity, the contract is resolved ---------------------------------------
{
  const root = tmp('ui-entities-extends');
  base(root, 'DS-INPUT', 1, { sizes: ['compact', 'regular'] });
  base(root, 'DS-FIELD', 1, { extends: 'DS-INPUT@1', states: [], events: [{ name: 'blur', meaning: 'it lost focus' }], sizes: ['large'], styles: [`${BASE('DS-FIELD')}/design/ds-field.css`] });
  screen(root, 'home');
  screen(root, 'home-dark', { extends: 'home', states: [{ name: 'dark', sample: `${SCREEN('home-dark')}/design/samples/default.html` }] });
  const r = ent.discover(root);
  eq('UI-ENT-3 no problem', '[]', JSON.stringify(r.problems));
  const m = byPath(r);
  const field = m.get(BASE('DS-FIELD'));
  eq('UI-ENT-3 extends is the path of the extended entity', BASE('DS-INPUT'), field.extends);
  eq('UI-ENT-3 the resolved states of a derived element are its base\'s when its own are empty', JSON.stringify(['default']), JSON.stringify(field.states.map((s) => s.name)));
  eq('UI-ENT-3 the resolved events are the base\'s first, then the own', JSON.stringify(['change', 'blur']), JSON.stringify(field.events.map((e) => e.name)));
  eq('UI-ENT-3 sizes are the union, base first', JSON.stringify(['compact', 'regular', 'large']), JSON.stringify(field.sizes));
  eq('UI-ENT-3 the base lists its direct extension', JSON.stringify(['DS-FIELD']), JSON.stringify(m.get(BASE('DS-INPUT')).derived));
  const dark = m.get(SCREEN('home-dark'));
  eq('UI-ENT-3 UI-STP-9 a screen that extends another takes the states of the extended screen first, then its own', JSON.stringify(['default', 'dark']), JSON.stringify(dark.states.map((s) => s.name)));
  eq('UI-ENT-3 a screen extends the path of the other screen', SCREEN('home'), dark.extends);
}

// ---- UI-ENT-4, UI-ENT-5: the problem codes -----------------------------------------------------------------------------------
{
  const root = tmp('ui-entities-problems');
  base(root, 'DS-OK', 1);
  // malformed: not JSON, a missing key, a bad extends spelling, a pointer to a missing file
  put(root, `${BASE('DS-JSON')}/design/ds-json.json`, '{ nope');
  base(root, 'DS-NOKEY', 1, { styles: undefined });
  base(root, 'DS-SPELL', 1, { extends: 'ds-ok@1' });
  base(root, 'DS-POINTER', 1, { styles: ['src/nowhere.css'] });
  // two passports with one ID
  base(root, 'DS-TWIN1', 1, { id: 'DS-TWIN' });
  base(root, 'DS-TWIN2', 1, { id: 'DS-TWIN' });
  // level-mismatch: missing, unknown, not the level of the path; and a folder of no shape
  base(root, 'DS-NOLEVEL', 1, { level: undefined });
  base(root, 'DS-UNKNOWNLEVEL', 1, { level: 'widget' });
  base(root, 'DS-WRONGLEVEL', 1, { level: 'block', builtFrom: ['DS-X'] });
  base(root, 'DS-SCREENLEVEL', 1, { level: 'screen' });
  base(root, 'DS-LAYOUTLEVEL', 1, { level: 'layout' });
  put(root, 'src/elsewhere/thing/design/thing.json', JSON.stringify({ level: 'base' }));
  // extends-missing: names nothing, names a malformed entity
  base(root, 'DS-GHOST', 1, { extends: 'DS-NOPE@1' });
  base(root, 'DS-OFBAD', 1, { extends: 'DS-NOKEY@1' });
  // cross-level-extends
  block(root, 'DS-CROSSBLOCK', 1, { extends: 'DS-OK@1' });
  base(root, 'DS-CROSSBASE', 1, { extends: 'DS-CROSSBLOCK@1' });
  screen(root, 'cross-screen', { extends: 'ds-ok' });
  screen(root, 'plain-screen');
  // a cycle with a tail
  base(root, 'DS-LOOPA', 1, { extends: 'DS-LOOPB@1' });
  base(root, 'DS-LOOPB', 1, { extends: 'DS-LOOPA@1' });
  base(root, 'DS-TAIL', 1, { extends: 'DS-LOOPA@1' });
  // a layout has no extends
  layout(root, 'main', { extends: 'main' });
  const r = ent.discover(root);
  const code = (p) => r.problems.filter((x) => x.path === p).map((x) => x.code).join(',');
  const pp = (dir, name) => `${dir}/design/${name}.json`;
  eq('UI-ENT-4 a passport that is not JSON is malformed', 'malformed', code(pp(BASE('DS-JSON'), 'ds-json')));
  eq('UI-ENT-4 UI-STP-8 a missing required key is malformed', 'malformed', code(pp(BASE('DS-NOKEY'), 'ds-nokey')));
  eq('UI-ENT-4 an extends not spelled as UI-STP-9 says is malformed', 'malformed', code(pp(BASE('DS-SPELL'), 'ds-spell')));
  eq('UI-ENT-4 UI-PAL-9 a pointer naming a missing file is malformed', 'malformed', code(pp(BASE('DS-POINTER'), 'ds-pointer')));
  eq('UI-ENT-4 UI-PAL-1 two passports with one ID are both malformed', 'malformed|malformed', [code(pp(BASE('DS-TWIN1'), 'ds-twin1')), code(pp(BASE('DS-TWIN2'), 'ds-twin2'))].join('|'));
  eq('UI-ENT-5 UI-STP-2 a missing level is a level mismatch', 'level-mismatch', code(pp(BASE('DS-NOLEVEL'), 'ds-nolevel')));
  eq('UI-ENT-5 UI-STP-2 a level outside the four is a level mismatch', 'level-mismatch', code(pp(BASE('DS-UNKNOWNLEVEL'), 'ds-unknownlevel')));
  eq('UI-ENT-5 UI-STR-16 a level that is not the level of the path is a level mismatch', 'level-mismatch', code(pp(BASE('DS-WRONGLEVEL'), 'ds-wronglevel')));
  for (const n of ['DS-WRONGLEVEL', 'DS-SCREENLEVEL', 'DS-LAYOUTLEVEL']) {
    eq(`UI-ENT-5 UI-LNK-9 [${n}] a passport on a base path that states another level is a level mismatch`, 'level-mismatch', code(pp(BASE(n), n.toLowerCase())));
    eq(`UI-ENT-3 UI-LNK-9 [${n}] its intact id is kept, so a declaration of it is not also unknown`, n, byPath(r).get(BASE(n)).id);
  }
  eq('UI-ENT-5 an entity folder whose path gives no level is a mismatch too', 'level-mismatch', code('src/elsewhere/thing/design/thing.json'));
  eq('UI-ENT-4 an extends naming no entity is extends-missing', 'extends-missing', code(pp(BASE('DS-GHOST'), 'ds-ghost')));
  eq('UI-ENT-4 an extends naming a malformed entity is extends-missing', 'extends-missing', code(pp(BASE('DS-OFBAD'), 'ds-ofbad')));
  eq('UI-ENT-5 UI-STR-15 a block that extends a base element is cross-level-extends', 'cross-level-extends', code(pp(BLOCK('DS-CROSSBLOCK'), 'ds-crossblock')));
  eq('UI-ENT-5 UI-STR-15 a base element that extends a block is cross-level-extends', 'cross-level-extends', code(pp(BASE('DS-CROSSBASE'), 'ds-crossbase')));
  eq('UI-ENT-5 UI-STR-15 a screen that extends another level\'s entity by folder name is cross-level-extends', 'cross-level-extends', code(pp(SCREEN('cross-screen'), 'cross-screen')));
  eq('UI-ENT-5 UI-STR-15 a layout that has an extends is malformed', 'malformed', code(pp(LAYOUT('main'), 'main')));
  const cross = r.problems.find((x) => x.code === 'cross-level-extends' && x.path.includes('ds-crossblock'));
  check('UI-ENT-5 the problem names both entities', cross && cross.reason.includes('DS-CROSSBLOCK') && cross.reason.includes('DS-OK'), JSON.stringify(cross));
  const cycles = r.problems.filter((x) => x.code === 'extends-cycle');
  eq('UI-ENT-4 one problem is returned for a cycle, naming its chain', 1, cycles.length);
  check('UI-ENT-4 the cycle names its chain from its smallest member', cycles[0] && cycles[0].chain === 'DS-LOOPA -> DS-LOOPB -> DS-LOOPA', JSON.stringify(cycles[0]));
  eq('UI-ENT-4 an entity that reaches the cycle has a contract that cannot be resolved: extends-missing', 'extends-missing', code(pp(BASE('DS-TAIL'), 'ds-tail')));
  // the problems are in byte order of path, then code, each with code, path and reason
  const keys = r.problems.map((x) => `${x.path}\0${x.code}`);
  eq('UI-ENT-4 the problems are in byte order of path, then code', JSON.stringify([...keys].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))), JSON.stringify(keys));
  check('UI-ENT-4 each problem is {code, path, reason}', r.problems.every((x) => typeof x.code === 'string' && typeof x.path === 'string' && typeof x.reason === 'string' && x.reason !== ''));
  // UI-ENT-3: an entity with a problem is returned with extends and the resolved keys null, and never stops the reading of the others
  const m = byPath(r);
  for (const dir of [BASE('DS-GHOST'), BLOCK('DS-CROSSBLOCK'), BASE('DS-LOOPA'), BASE('DS-TAIL'), BASE('DS-NOKEY')]) {
    const e = m.get(dir);
    eq(`UI-ENT-3 [${dir}] an entity with a problem has extends and the resolved keys null`, JSON.stringify([null, null]), JSON.stringify([e.extends, e.states]));
  }
  check('UI-ENT-3 the other entities are read in spite of the problems', m.get(BASE('DS-OK')).states.length === 1 && m.get(SCREEN('plain-screen')).states.length === 1);
  eq('UI-ENT-3 every entity folder with a passport is an entry, a problem or not', 23, r.entries.length);
}

// ---- UI-STR-15: extends stays within one level ----------------------------------------------------------------------------------------
{
  const root = tmp('ui-entities-levels');
  base(root, 'DS-B1', 1);
  base(root, 'DS-B2', 1, { extends: 'DS-B1@1' });
  block(root, 'DS-K1', 1);
  block(root, 'DS-K2', 1, { extends: 'DS-K1@1' });
  screen(root, 's1');
  screen(root, 's2', { extends: 's1' });
  const r = ent.discover(root);
  eq('UI-STR-15 base to base, block to block and screen to screen are accepted', '[]', JSON.stringify(r.problems));
  const m = byPath(r);
  eq('UI-STR-15 base to base resolves', BASE('DS-B1'), m.get(BASE('DS-B2')).extends);
  eq('UI-STR-15 block to block resolves', BLOCK('DS-K1'), m.get(BLOCK('DS-K2')).extends);
  eq('UI-STR-15 screen to screen resolves', SCREEN('s1'), m.get(SCREEN('s2')).extends);
  // across levels: every pair of levels the passports can name
  const cross = tmp('ui-entities-cross');
  base(cross, 'DS-B1', 1);
  block(cross, 'DS-K1', 1);
  block(cross, 'DS-K2', 1, { extends: 'DS-B1@1' });
  base(cross, 'DS-B2', 1, { extends: 'DS-K1@1' });
  screen(cross, 's1');
  screen(cross, 'ds-b1');
  screen(cross, 's2', { extends: 'ds-k1' });
  const x = ent.discover(cross);
  eq('UI-STR-15 an extension across levels is an error, never accepted', JSON.stringify([
    `cross-level-extends ${BASE('DS-B2')}/design/ds-b2.json`, `cross-level-extends ${BLOCK('DS-K2')}/design/ds-k2.json`, `cross-level-extends ${SCREEN('s2')}/design/s2.json`,
  ].sort()), JSON.stringify(codes(x).filter((c) => c.startsWith('cross-level')).sort()));
  // a screen cannot extend a layout and a layout has no extends
  const lay = tmp('ui-entities-layout');
  layout(lay, 'main');
  screen(lay, 'home', { extends: 'main' });
  eq('UI-STR-15 a screen that extends a layout is across levels', 'cross-level-extends', ent.discover(lay).problems.find((p) => p.path.includes('/home/')).code);
}

// ---- UI-STR-16, UI-STP-2: the level is stated twice and the two must agree --------------------------------------------------------------------
{
  for (const [label, dir, level, expect] of [
    ['a base passport in a base path', BASE('DS-A'), 'base', ''],
    ['a block passport in a block path', BLOCK('DS-A'), 'block', ''],
    ['a block passport in a feature block path', FBLOCK('DS-A'), 'block', ''],
    ['a screen passport in a screen path', SCREEN('a'), 'screen', ''],
    ['a layout passport in a layout path', LAYOUT('a'), 'layout', ''],
    ['a block passport in a base path', BASE('DS-A'), 'block', 'level-mismatch'],
    ['a screen passport in a base path', BASE('DS-A'), 'screen', 'level-mismatch'],
    ['a base passport in a block path', BLOCK('DS-A'), 'base', 'level-mismatch'],
    ['a layout passport in a screen path', SCREEN('a'), 'layout', 'level-mismatch'],
    ['a screen passport in a layout path', LAYOUT('a'), 'screen', 'level-mismatch'],
    ['a passport of no known level', BASE('DS-A'), 'molecule', 'level-mismatch'],
  ]) {
    const root = tmp('ui-entities-level');
    const name = path.posix.basename(dir);
    const doc = {
      base: { level, id: 'DS-A', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `${dir}/design/s.html` }], events: [], textSlots: [], styles: [`${dir}/design/a.css`] },
      block: { level, id: 'DS-A', version: 1, builtFrom: ['DS-X'], sizes: [], variants: [], states: [{ name: 'default', sample: `${dir}/design/s.html` }], events: [], textSlots: [], styles: [`${dir}/design/a.css`] },
      screen: { level, route: '/a', layout: 'main', builtFrom: ['DS-X'], states: [{ name: 'default', sample: `${dir}/design/s.html` }] },
      layout: { level, slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: `${dir}/design/s.html` }] },
    }[['base', 'block', 'screen', 'layout'].includes(level) ? level : 'base'];
    put(root, `${dir}/design/s.html`, '<p></p>');
    put(root, `${dir}/design/a.css`, 'x');
    put(root, `${dir}/design/${name}.json`, JSON.stringify(doc));
    const r = ent.discover(root);
    eq(`UI-STR-16 UI-STP-2 ${label}: the problem code`, expect, r.problems.map((p) => p.code).join(','));
  }
  // found by the design subfolder with the passport, wherever the tree holds it, and by nothing else
  const root = tmp('ui-entities-found');
  base(root, 'DS-A', 1);
  put(root, 'src/ui/base/controls/ds-noprint/ds-noprint.component.ts', 'export class A {}');
  put(root, 'src/ui/base/controls/ds-noprint/design/samples/default.html', '<p></p>');
  eq('UI-STR-16 a folder with code and a design folder but no passport is no entity', JSON.stringify([BASE('DS-A')]), JSON.stringify(ent.discover(root).entries.map((e) => e.path)));
}

// ---- UI-ENT-7: a directory that holds the board marker is not walked, whatever it is called or holds ---------------------------
{
  const root = tmp('ui-entities-board');
  base(root, 'DS-A', 1);
  screen(root, 'order-list');
  const clean = ent.discover(root);
  const names = JSON.stringify(clean.entries.map((e) => e.path));
  // a board built into `ui-board/`: the passports it copied sit below `files/`; an entity-shaped folder sits directly in it too
  put(root, 'ui-board/.ui-board', 'x');
  fs.cpSync(path.join(root, BASE('DS-A')), path.join(root, 'ui-board', 'files', BASE('DS-A')), { recursive: true });
  fs.cpSync(path.join(root, BASE('DS-A')), path.join(root, 'ui-board', ...BASE('DS-A').split('/')), { recursive: true });
  const r = ent.discover(root);
  eq('UI-ENT-7 the entities of a root with a board inside are those of the root without it', names, JSON.stringify(r.entries.map((e) => e.path)));
  eq('UI-ENT-7 and no problem comes from the copied passports', JSON.stringify(clean.problems), JSON.stringify(r.problems));
  // the marker decides, not the name: a marked directory with another name is skipped, a directory called ui-board with no marker is walked
  put(root, 'other-name/.ui-board', 'x');
  fs.cpSync(path.join(root, BASE('DS-A')), path.join(root, 'other-name', 'files', BASE('DS-A')), { recursive: true });
  eq('UI-ENT-7 a marked directory with any name is skipped', names, JSON.stringify(ent.discover(root).entries.map((e) => e.path)));
  fs.rmSync(path.join(root, 'ui-board', '.ui-board'));
  check('UI-ENT-7 a directory called ui-board without the marker is walked', ent.discover(root).entries.some((e) => e.path === `ui-board/files/${BASE('DS-A')}`), names);
  // a tool built on the module inherits the skip: ui-linkage check reads the same entities, with the board in the root
  const lroot = tmp('ui-entities-board-linkage');
  base(lroot, 'DS-A', 1);
  put(lroot, 'ui-board/.ui-board', 'x');
  fs.cpSync(path.join(lroot, BASE('DS-A')), path.join(lroot, 'ui-board', 'files', BASE('DS-A')), { recursive: true });
  const lk = run(LINKAGE, ['--root', lroot, 'check']);
  check('UI-ENT-7 ui-linkage reads one element with a board inside the root, none from the copies', /\(1 elements,/.test(lk.stdout), lk.stdout + lk.stderr);
}

// ---- UI-ENT-6, UI-STR-17: a directory of the old layout is an error that names the migration section ---------------------------
{
  const oldDirs = [
    'design/palette', 'design/samples', 'design/style/screens',
    'src/features/shop/pages', 'src/features/shop/components', 'src/ui/inputs',
  ];
  for (const dir of oldDirs) {
    const root = tmp('ui-entities-old');
    base(root, 'DS-A', 1);
    fs.mkdirSync(path.join(root, ...dir.split('/')), { recursive: true }); // the directory only, whatever it holds: here nothing
    let err = null;
    let result = null;
    try { result = ent.discover(root); } catch (e) { err = e; }
    check(`UI-ENT-6 [${dir}] the module raises an error and returns nothing`, err !== null && result === null, String(err));
    check(`UI-ENT-6 UI-STR-17 [${dir}] the message names the directory and the migration section`, err !== null && err.message.includes(dir) && err.message.includes(MIGRATION) && err.message.includes('stack/ui/README.md'), err && err.message);
    check(`UI-ENT-6 [${dir}] the error is a usage error of the tool that calls the module`, err instanceof ent.UsageError && err instanceof ent.OldLayoutError, String(err));
    eq(`UI-ENT-6 [${dir}] the error lists the directory found`, JSON.stringify([dir]), JSON.stringify(err && err.dirs));
  }
  // every directory found is named, sorted
  const root = tmp('ui-entities-old-all');
  base(root, 'DS-A', 1);
  for (const dir of oldDirs) put(root, `${dir}/x.txt`, 'x');
  let err = null;
  try { ent.discover(root); } catch (e) { err = e; }
  eq('UI-ENT-6 every directory found is named, relative to the root, in byte order', JSON.stringify([...oldDirs].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))), JSON.stringify(err && err.dirs));
  check('UI-ENT-6 the message names every directory', err !== null && oldDirs.every((d) => err.message.includes(d)), err && err.message);
  eq('UI-ENT-6 findOldLayout returns the same list without raising', JSON.stringify(err && err.dirs), JSON.stringify(ent.findOldLayout(root)));
  // the places of the new layout that look alike are no old directory
  const fine = tmp('ui-entities-not-old');
  base(fine, 'DS-A', 1);
  put(fine, `${BASE('DS-A')}/design/samples/default.html`, '<p></p>');
  put(fine, 'src/ui/blocks/forms/x/x.ts', 'x');
  put(fine, 'src/ui/index.ts', 'export {};');
  put(fine, 'design/palette', 'a file, not a directory');
  put(fine, 'src/features/shop/screens/home/design/samples/default.html', '<p></p>');
  put(fine, 'src/features/shop/blocks/x/x.ts', 'x');
  eq('UI-ENT-6 design/samples inside an entity, src/ui/base and blocks, a file named palette and a screens folder are no old directory', '[]', JSON.stringify(ent.findOldLayout(fine)));
  check('UI-ENT-6 and discovery runs on such a tree', ent.discover(fine).entries.length === 1);

  // a tool that calls the module ends with that message and its usage-error exit code, never with a result (UI-STR-17)
  const proj = tmp('ui-entities-old-tool');
  base(proj, 'DS-A', 1);
  put(proj, 'src/a.ts', '// implements DS-A@1');
  put(proj, 'design/palette/DS-A.json', '{}');
  const check1 = run(LINKAGE, ['--root', proj, 'check']);
  eq('UI-ENT-6 UI-STR-17 ui-linkage check on an old layout: exit 2', 2, check1.status);
  eq('UI-ENT-6 ui-linkage check prints nothing on standard output, never an OK line with no entity', '', check1.stdout);
  check('UI-ENT-6 UI-STR-17 ui-linkage check names the directory and the migration section on standard error', check1.stderr.includes('design/palette') && check1.stderr.includes(MIGRATION), check1.stderr);
  const map1 = run(LINKAGE, ['--root', proj, 'map']);
  eq('UI-ENT-6 ui-linkage map on an old layout: exit 2', 2, map1.status);
  eq('UI-ENT-6 ui-linkage map prints no JSON document', '', map1.stdout);
  // the same project without the old directory is checked
  fs.rmSync(path.join(proj, 'design'), { recursive: true, force: true });
  const ok = run(LINKAGE, ['--root', proj, 'check']);
  eq('UI-STR-17 the migrated project is checked', 'ui-linkage: OK (1 elements, 1 components)\n', ok.stdout);
}

// ---- UI-PAL-17, UI-PAL-18, UI-ENT-4, UI-STP-8: the optional list `customProperties` of a base element or a block ------------
{
  const root = tmp('ui-entities-custom-properties');
  const pp = (dir, name) => `${dir}/design/${name}.json`;
  base(root, 'DS-LIST', 1, { customProperties: ['--width-chars', '--Gap_1', '---x', '--0'] });
  base(root, 'DS-EMPTY', 1, { customProperties: [] });
  base(root, 'DS-NONE', 1);
  base(root, 'DS-CHILD', 1, { extends: 'DS-LIST@1' });
  base(root, 'DS-CHILDLIST', 1, { extends: 'DS-LIST@1', customProperties: ['--own'] });
  block(root, 'DS-BLOCKLIST', 1, { customProperties: ['--cols'] });
  const bad = {
    'DS-NOTARRAY': '--width', 'DS-NOTARRAYOBJ': { '--a': 1 }, 'DS-NULL': null, 'DS-NONSTRING': [1], 'DS-NOPREFIX': ['width'], 'DS-ONEDASH': ['-width'], 'DS-DASHES': ['--'],
    'DS-SPACE': ['--a b'], 'DS-COLON': ['--a:b'], 'DS-DUP': ['--a', '--a'], 'DS-EMPTYNAME': [''], 'DS-DOT': ['--a.b'],
  };
  for (const [id, v] of Object.entries(bad)) base(root, id, 1, { customProperties: v });
  base(root, 'DS-CASE', 1, { customProperties: ['--a', '--A'] });
  block(root, 'DS-BLOCKBAD', 1, { customProperties: 'x' });
  screen(root, 'with-list', { customProperties: 'ignored' });
  layout(root, 'with-list', { customProperties: 7 });
  const r = ent.discover(root);
  const code = (p) => r.problems.filter((x) => x.path === p).map((x) => x.code).join(',');
  const own = (id) => r.entries.find((e) => e.id === id).own.customProperties.join(' ');
  eq('UI-PAL-17 UI-PAL-4 UI-STP-4 the list is read in the order written, letter case kept, digits, "-" and "_" allowed', '--width-chars --Gap_1 ---x --0', own('DS-LIST'));
  eq('UI-PAL-17 an empty list is the same as no key: no property', '', own('DS-EMPTY'));
  eq('UI-PAL-17 an element without the key lists no property', '', own('DS-NONE'));
  eq('UI-PAL-17 two names that differ in letter case are two names, not a duplicate', '', code(pp(BASE('DS-CASE'), 'ds-case')));
  eq('UI-PAL-17 UI-PAL-4 UI-STP-5 a block carries the list too', '--cols', own('DS-BLOCKLIST'));
  for (const id of Object.keys(bad)) eq(`UI-PAL-17 UI-ENT-4 a value or an entry that UI-PAL-17 does not describe makes the passport of ${id} malformed`, 'malformed', code(pp(BASE(id), id.toLowerCase())));
  eq('UI-PAL-17 UI-ENT-4 UI-STP-8 a block with a value that is no array is malformed', 'malformed', code(pp(BLOCK('DS-BLOCKBAD'), 'ds-blockbad')));
  eq('UI-PAL-17 UI-ENT-4 the reason names the key and the entry', '"customProperties" entry "--" must be "--" followed by letters, digits, "-" or "_"', r.problems.find((x) => x.path === pp(BASE('DS-DASHES'), 'ds-dashes')).reason);
  eq('UI-PAL-17 UI-ENT-4 the reason of a duplicate names the entry', '"customProperties" entry "--a" is duplicated', r.problems.find((x) => x.path === pp(BASE('DS-DUP'), 'ds-dup')).reason);
  const sl = r.problems.filter((x) => x.path.includes('/screens/') || x.path.includes('/layouts/'));
  check('UI-PAL-17 UI-STP-8 a screen passport and a layout passport define no such key: it is ignored, whatever its value', sl.length === 0, JSON.stringify(sl));
  eq('UI-PAL-18 an element that extends another has an empty own list, whatever the chain lists', '', own('DS-CHILD'));
  eq('UI-PAL-18 an element that extends another and lists names has its own names and none of the chain', '--own', own('DS-CHILDLIST'));
  const resolved = r.entries.find((e) => e.id === 'DS-CHILDLIST');
  check('UI-PAL-18 the list is no entry of the resolved contract that UI-PAL-11 builds', !('customProperties' in resolved) && resolved.states !== null, 'the resolved entry carries it');
  const el = (id) => require(LINKAGE).readPalette(root).elements.get(id);
  eq('UI-PAL-17 UI-PAL-18 the palette gives its readers the own list of each element', '--own||--width-chars --Gap_1 ---x --0', [el('DS-CHILDLIST'), el('DS-CHILD'), el('DS-LIST')].map((e) => e.customProperties.join(' ')).join('|'));
}

// ---- UI-PAL-19, UI-PAL-20, UI-PAL-4, UI-ENT-4, UI-STP-4, UI-STP-5, UI-STP-8: the optional list `ownedTags` of a base element or a block -------
{
  const root = tmp('ui-entities-owned-tags');
  const pp = (dir, name) => `${dir}/design/${name}.json`;
  base(root, 'DS-LIST', 1, { ownedTags: ['h1', 'h2', 'h6', 'x-tag', 'a1'] });
  base(root, 'DS-NONE', 1);
  base(root, 'DS-CHILD', 1, { extends: 'DS-LIST@1' });
  base(root, 'DS-CHILDLIST', 1, { extends: 'DS-LIST@1', ownedTags: ['p'] });
  base(root, 'DS-BOTH', 1, { ownedTags: ['h1'], customProperties: ['--a'] });
  block(root, 'DS-BLOCKLIST', 1, { ownedTags: ['section', 'div'] });
  const bad = {
    'DS-EMPTY': [], 'DS-NOTARRAY': 'h1', 'DS-NOTARRAYOBJ': { h1: 1 }, 'DS-NULL': null, 'DS-NUM': 7, 'DS-NONSTRING': ['h1', 1], 'DS-UPPER': ['H1'], 'DS-MIXED': ['hH'],
    'DS-DIGIT': ['1h'], 'DS-DASH': ['-h'], 'DS-UNDER': ['h_1'], 'DS-SPACE': ['h 1'], 'DS-ANGLE': ['<h1>'], 'DS-EMPTYNAME': [''], 'DS-DUP': ['h1', 'h2', 'h1'], 'DS-NONASCII': ['hé'],
  };
  for (const [id, v] of Object.entries(bad)) base(root, id, 1, { ownedTags: v });
  block(root, 'DS-BLOCKBAD', 1, { ownedTags: [] });
  screen(root, 'with-list', { ownedTags: 'ignored' });
  layout(root, 'with-list', { ownedTags: 7 });
  const r = ent.discover(root);
  const code = (p) => r.problems.filter((x) => x.path === p).map((x) => x.code).join(',');
  const reason = (p) => r.problems.find((x) => x.path === p).reason;
  const own = (id) => r.entries.find((e) => e.id === id).own.ownedTags.join(' ');
  eq('UI-PAL-19 UI-PAL-4 UI-STP-4 the list is read in the order written: letters, digits and "-" after the first letter', 'h1 h2 h6 x-tag a1', own('DS-LIST'));
  eq('UI-PAL-19 an element without the key owns no root tag', '', own('DS-NONE'));
  eq('UI-PAL-19 UI-PAL-4 UI-STP-5 a block carries the list too', 'section div', own('DS-BLOCKLIST'));
  eq('UI-PAL-19 UI-PAL-17 the two lists are independent keys of one passport', 'h1', own('DS-BOTH'));
  eq('UI-PAL-19 a valid list makes no passport malformed', '', code(pp(BASE('DS-LIST'), 'ds-list')));
  for (const id of Object.keys(bad)) eq(`UI-PAL-19 UI-ENT-4 a value or an entry that UI-PAL-19 does not describe makes the passport of ${id} malformed`, 'malformed', code(pp(BASE(id), id.toLowerCase())));
  eq('UI-PAL-19 UI-ENT-4 UI-STP-8 a block with an empty list is malformed', 'malformed', code(pp(BLOCK('DS-BLOCKBAD'), 'ds-blockbad')));
  eq('UI-PAL-19 UI-ENT-4 an empty list has no meaning of its own and the reason says so', '"ownedTags" must not be empty: leave the key out for an element that owns no root tag', reason(pp(BASE('DS-EMPTY'), 'ds-empty')));
  eq('UI-PAL-19 UI-ENT-4 the reason of a value that is no array names the key and the value', '"ownedTags" must be an array of root tag names, got "h1"', reason(pp(BASE('DS-NOTARRAY'), 'ds-notarray')));
  eq('UI-PAL-19 UI-ENT-4 the reason of an upper-case name names the key and the entry: a tag is compared with letter case', '"ownedTags" entry "H1" must be a lower-case tag name: a letter a-z followed by letters a-z, digits or "-"', reason(pp(BASE('DS-UPPER'), 'ds-upper')));
  eq('UI-PAL-19 UI-ENT-4 the reason of a duplicate names the entry', '"ownedTags" entry "h1" is duplicated', reason(pp(BASE('DS-DUP'), 'ds-dup')));
  const sl = r.problems.filter((x) => x.path.includes('/screens/') || x.path.includes('/layouts/'));
  check('UI-PAL-19 UI-STP-8 a screen passport and a layout passport define no such key: it is ignored, whatever its value', sl.length === 0, JSON.stringify(sl));
  eq('UI-PAL-20 an element that extends another has an empty own list, whatever the chain lists', '', own('DS-CHILD'));
  eq('UI-PAL-20 an element that extends another and lists tags has its own tags and none of the chain', 'p', own('DS-CHILDLIST'));
  const resolved = r.entries.find((e) => e.id === 'DS-CHILDLIST');
  check('UI-PAL-20 the list is no entry of the resolved contract that UI-PAL-11 builds', !('ownedTags' in resolved) && resolved.states !== null, 'the resolved entry carries it');
  const el = (id) => require(LINKAGE).readPalette(root).elements.get(id);
  eq('UI-PAL-19 UI-PAL-20 the palette gives its readers the own list of each element', 'p||h1 h2 h6 x-tag a1', [el('DS-CHILDLIST'), el('DS-CHILD'), el('DS-LIST')].map((e) => e.ownedTags.join(' ')).join('|'));
}

// ---- UI-PAL-40, UI-PAL-41, UI-PAL-42, UI-PAL-4, UI-ENT-4, UI-STP-4, UI-STP-5, UI-STP-8: the optional list `ownedAttributes` of a base element or a block
{
  const root = tmp('ui-entities-owned-attributes');
  const pp = (dir, name) => `${dir}/design/${name}.json`;
  base(root, 'DS-LIST', 1, { ownedAttributes: ['data-do', 'href', 'a1-'] });
  base(root, 'DS-NONE', 1);
  base(root, 'DS-CHILD', 1, { extends: 'DS-LIST@1' });
  base(root, 'DS-CHILDLIST', 1, { extends: 'DS-LIST@1', ownedAttributes: ['type'] });
  block(root, 'DS-BLOCKLIST', 1, { ownedAttributes: ['id'] });
  const bad = {
    'DS-EMPTY': [], 'DS-NOTARRAY': 'href', 'DS-NOTARRAYOBJ': { href: 1 }, 'DS-NULL': null, 'DS-NUM': 7, 'DS-NONSTRING': ['href', 1], 'DS-UPPER': ['Href'],
    'DS-DIGIT': ['1a'], 'DS-DASH': ['-a'], 'DS-UNDER': ['a_b'], 'DS-SPACE': ['a b'], 'DS-EMPTYNAME': [''], 'DS-DUP': ['href', 'data-do', 'href'], 'DS-NONASCII': ['h\u00e9'],
  };
  for (const [id, v] of Object.entries(bad)) base(root, id, 1, { ownedAttributes: v });
  block(root, 'DS-BLOCKBAD', 1, { ownedAttributes: [] });
  screen(root, 'with-list', { ownedAttributes: 'ignored' });
  layout(root, 'with-list', { ownedAttributes: 7 });
  const r = ent.discover(root);
  const code = (p) => r.problems.filter((x) => x.path === p).map((x) => x.code).join(',');
  const reason = (p) => r.problems.find((x) => x.path === p).reason;
  const own = (id) => r.entries.find((e) => e.id === id).own.ownedAttributes.join(' ');
  eq('UI-PAL-40 UI-PAL-4 UI-STP-4 the list is read in the order written', 'data-do href a1-', own('DS-LIST'));
  eq('UI-PAL-40 an element without the key declares none', '', own('DS-NONE'));
  eq('UI-PAL-40 UI-PAL-4 UI-STP-5 a block carries the list too', 'id', own('DS-BLOCKLIST'));
  eq('UI-PAL-40 a valid list makes no passport malformed', '', code(pp(BASE('DS-LIST'), 'ds-list')));
  for (const id of Object.keys(bad)) eq(`UI-PAL-40 UI-PAL-42 UI-ENT-4 a value or an entry that UI-PAL-40 does not describe makes the passport of ${id} malformed`, 'malformed', code(pp(BASE(id), id.toLowerCase())));
  eq('UI-PAL-42 UI-ENT-4 UI-STP-8 a block with an empty list is malformed', 'malformed', code(pp(BLOCK('DS-BLOCKBAD'), 'ds-blockbad')));
  eq('UI-PAL-42 the reason of an empty list names the key', '"ownedAttributes" must not be empty: leave the key out for an element that declares none', reason(pp(BASE('DS-EMPTY'), 'ds-empty')));
  eq('UI-PAL-42 the reason of a value that is no array names the key and the value', '"ownedAttributes" must be an array of attribute names, got "href"', reason(pp(BASE('DS-NOTARRAY'), 'ds-notarray')));
  eq('UI-PAL-42 the reason of an ill-formed name names the entry', '"ownedAttributes" entry "Href" must be a lower-case attribute name: a letter a-z followed by letters a-z, digits or "-"', reason(pp(BASE('DS-UPPER'), 'ds-upper')));
  eq('UI-PAL-42 the reason of a repeated name names the entry', '"ownedAttributes" entry "href" is duplicated', reason(pp(BASE('DS-DUP'), 'ds-dup')));
  const sl = r.problems.filter((x) => x.path.includes('/screens/') || x.path.includes('/layouts/'));
  check('UI-PAL-40 UI-STP-8 a screen passport and a layout passport define no such key: it is ignored, whatever its value', sl.length === 0, JSON.stringify(sl));
  eq('UI-PAL-41 an element that extends another has an empty own list, whatever the chain lists', '', own('DS-CHILD'));
  eq('UI-PAL-41 an element that extends another and lists names has its own names and none of the chain', 'type', own('DS-CHILDLIST'));
  const resolved = r.entries.find((e) => e.id === 'DS-CHILDLIST');
  check('UI-PAL-41 the list is no entry of the resolved contract that UI-PAL-11 builds', !('ownedAttributes' in resolved) && resolved.states !== null, 'the resolved entry carries it');
  const el = (id) => require(LINKAGE).readPalette(root).elements.get(id);
  eq('UI-PAL-40 UI-PAL-41 the palette gives its readers the own list of each element', 'type||data-do href a1-', [el('DS-CHILDLIST'), el('DS-CHILD'), el('DS-LIST')].map((e) => e.ownedAttributes.join(' ')).join('|'));
}

// ---- UI-PAL-28, UI-PAL-29, UI-PAL-30, UI-PAL-3, UI-PAL-4, UI-ENT-4, UI-STP-4, UI-STP-5, UI-STP-8: the optional list `clipped` of a base element or a block ----
{
  const root = tmp('ui-entities-clipped');
  const pp = (dir, name) => `${dir}/design/${name}.json`;
  const e = (selector, reason = 'the full text is in the title') => ({ selector, reason });
  base(root, 'DS-LIST', 1, { clipped: [e('.label'), e(':where(:scope).tag > .name', 'a name is cut at the edge of a chip')] });
  base(root, 'DS-NONE', 1);
  base(root, 'DS-EMPTY', 1, { clipped: [] });
  base(root, 'DS-CHILD', 1, { extends: 'DS-LIST@1' });
  base(root, 'DS-CHILDLIST', 1, { extends: 'DS-LIST@1', clipped: [e('.own')] });
  base(root, 'DS-ALL', 1, { clipped: [e('.a')], ownedTags: ['h1'], customProperties: ['--a'] });
  // Two selectors that differ in letter case, and selectors of any spelling that are not duplicates, are all valid: the passport reader judges the shape only.
  base(root, 'DS-CASE', 1, { clipped: [e('.Box'), e('.box'), e('.a, .b'), e('.a'), e('"unclosed'), e('.x[y="'), e('/* open'), e('(('), e('\\')] });
  block(root, 'DS-BLOCKLIST', 1, { clipped: [e('.cell')] });
  const bad = {
    'DS-NOTARRAY': 'x', 'DS-OBJ': { selector: '.a', reason: 'r' }, 'DS-NULL': null, 'DS-NUM': 7, 'DS-BOOL': false,
    'DS-ENTSTR': ['.a'], 'DS-ENTNULL': [null], 'DS-ENTNUM': [1], 'DS-ENTARR': [['.a', 'r']], 'DS-ENTTRUE': [true],
    'DS-EXTRAKEY': [{ selector: '.a', reason: 'r', note: 'x' }], 'DS-OTHERKEYS': [{ sel: '.a', why: 'r' }], 'DS-ENTEMPTYOBJ': [{}],
    'DS-NOREASON': [{ selector: '.a' }], 'DS-NOSELECTOR': [{ reason: 'r' }],
    'DS-SELNUM': [{ selector: 1, reason: 'r' }], 'DS-REASONNUM': [{ selector: '.a', reason: 1 }], 'DS-SELNULL': [{ selector: null, reason: 'r' }], 'DS-REASONNULL': [{ selector: '.a', reason: null }],
    'DS-SELARR': [{ selector: ['.a'], reason: 'r' }], 'DS-REASONOBJ': [{ selector: '.a', reason: {} }],
    'DS-SELEMPTY': [e('')], 'DS-SELBLANK': [e('   ')], 'DS-SELTAB': [e('\t\n')], 'DS-REASONEMPTY': [e('.a', '')], 'DS-REASONBLANK': [e('.a', ' \t\n ')], 'DS-REASONNBSP': [e('.a', ' ')],
    'DS-DUP': [e('.a'), e('.b'), e('.a')], 'DS-DUPSPACE': [e('.a  .b'), e('.a .b')], 'DS-DUPEDGE': [e('.a'), e('  .a\n')], 'DS-DUPESC': [e('.box'), e('.\\62 ox')], 'DS-DUPESC2': [e('.b\\6fx'), e('.bo\\78')],
    'DS-DUPCOMMENT': [e('.a .b'), e('.a/* x */.b')], 'DS-DUPTAB': [e('.a\t.b'), e('.a\n.b')], 'DS-DUPUNREAD': [e('"unclosed'), e('"unclosed')], 'DS-DUPUNREAD2': [e('((', 'r1'), e('((', 'r2')],
    'DS-DUPATTR': [e('[data\\2d x="a"]'), e('[data-x="a"]')], 'DS-DUPCRLF': [e('.a\r\n.b'), e('.a .b')],
  };
  for (const [id, v] of Object.entries(bad)) base(root, id, 1, { clipped: v });
  block(root, 'DS-BLOCKBAD', 1, { clipped: [{ selector: '.a' }] });
  screen(root, 'with-list', { clipped: 'ignored' });
  layout(root, 'with-list', { clipped: 7 });
  const r = ent.discover(root);
  const code = (p) => r.problems.filter((x) => x.path === p).map((x) => x.code).join(',');
  const reason = (p) => r.problems.find((x) => x.path === p).reason;
  const own = (id) => JSON.stringify(r.entries.find((x) => x.id === id).own.clipped);
  eq('UI-PAL-28 UI-PAL-4 UI-STP-4 the list is read in the order written, each entry as written', JSON.stringify([e('.label'), e(':where(:scope).tag > .name', 'a name is cut at the edge of a chip')]), own('DS-LIST'));
  eq('UI-PAL-28 an element without the key declares no place', '[]', own('DS-NONE'));
  eq('UI-PAL-28 an empty array declares no place and makes no passport malformed', '[]|', `${own('DS-EMPTY')}|${code(pp(BASE('DS-EMPTY'), 'ds-empty'))}`);
  eq('UI-PAL-28 UI-PAL-4 UI-STP-5 a block carries the list too', JSON.stringify([e('.cell')]), own('DS-BLOCKLIST'));
  eq('UI-PAL-28 UI-PAL-4 the three optional lists are independent keys of one passport', JSON.stringify([e('.a')]), own('DS-ALL'));
  eq('UI-PAL-28 UI-PAL-29 a valid list makes no passport malformed', '', code(pp(BASE('DS-LIST'), 'ds-list')));
  eq('UI-PAL-29 two selectors that differ in letter case, or that only share a part, are not duplicates, and a selector that is no selector is no malformed shape', '', code(pp(BASE('DS-CASE'), 'ds-case')));
  for (const id of Object.keys(bad)) eq(`UI-PAL-29 UI-ENT-4 a value or an entry that UI-PAL-29 does not describe makes the passport of ${id} malformed`, 'malformed', code(pp(BASE(id), id.toLowerCase())));
  eq('UI-PAL-29 UI-ENT-4 UI-STP-8 a block with an entry that lacks the reason is malformed', 'malformed', code(pp(BLOCK('DS-BLOCKBAD'), 'ds-blockbad')));
  eq('UI-PAL-29 UI-ENT-4 the entity of a malformed passport gets no resolved contract', 'null', JSON.stringify((r.entries.find((x) => x.id === 'DS-DUP') || { states: null }).states));
  eq('UI-PAL-29 UI-ENT-4 the reason of a value that is no array names the key and the value', '"clipped" must be an array of {"selector", "reason"} objects, got "x"', reason(pp(BASE('DS-NOTARRAY'), 'ds-notarray')));
  eq('UI-PAL-29 UI-ENT-4 the reason of an entry that is no object names the key and the entry', '"clipped" entry ".a" must be an object with the keys "selector" and "reason"', reason(pp(BASE('DS-ENTSTR'), 'ds-entstr')));
  eq('UI-PAL-29 UI-ENT-4 the reason of a key outside the two names the key', '"clipped" entry {"selector":".a","reason":"r","note":"x"} has the key "note"; only "selector" and "reason" are allowed', reason(pp(BASE('DS-EXTRAKEY'), 'ds-extrakey')));
  eq('UI-PAL-29 UI-ENT-4 the reason of a missing key names the key', '"clipped" entry {"selector":".a"} lacks the key "reason"', reason(pp(BASE('DS-NOREASON'), 'ds-noreason')));
  eq('UI-PAL-29 UI-ENT-4 the reason of a blank selector names the key', '"clipped" entry {"selector":"   ","reason":"the full text is in the title"}: "selector" must be a string with at least one character other than white space', reason(pp(BASE('DS-SELBLANK'), 'ds-selblank')));
  eq('UI-PAL-29 UI-ENT-4 the reason of a repeated selector names it and says why', '"clipped" entry ".a" repeats a selector: one entry covers every rule with that selector', reason(pp(BASE('DS-DUP'), 'ds-dup')));
  eq('UI-PAL-29 UI-ENT-4 a selector that repeats after the normalisation of UI-WEB-560 is named as the second entry spells it', '"clipped" entry ".bo\\\\78" repeats a selector: one entry covers every rule with that selector', reason(pp(BASE('DS-DUPESC2'), 'ds-dupesc2')));
  const sl = r.problems.filter((x) => x.path.includes('/screens/') || x.path.includes('/layouts/'));
  check('UI-PAL-28 UI-STP-8 a screen passport and a layout passport define no such key: it is ignored, whatever its value', sl.length === 0, JSON.stringify(sl));
  eq('UI-PAL-30 an element that extends another has an empty own list, whatever the chain lists', '[]', own('DS-CHILD'));
  eq('UI-PAL-30 an element that extends another and lists places has its own and none of the chain', JSON.stringify([e('.own')]), own('DS-CHILDLIST'));
  const resolved = r.entries.find((x) => x.id === 'DS-CHILDLIST');
  check('UI-PAL-30 the list is no entry of the resolved contract that UI-PAL-11 builds', !('clipped' in resolved) && resolved.states !== null, 'the resolved entry carries it');
  const el = (id) => require(LINKAGE).readPalette(root).elements.get(id);
  eq('UI-PAL-28 UI-PAL-30 the palette gives its readers the own list of each element', JSON.stringify([[e('.own')], [], [e('.label'), e(':where(:scope).tag > .name', 'a name is cut at the edge of a chip')]]), JSON.stringify([el('DS-CHILDLIST'), el('DS-CHILD'), el('DS-LIST')].map((x) => x.clipped)));
  // UI-PAL-3: the key is no reason for a new version, so a passport that differs from another only in `clipped` is the same element at the same version.
  const lroot = tmp('ui-entities-clipped-version');
  base(lroot, 'DS-V', 1, { clipped: [e('.a')] });
  const lk = run(LINKAGE, ['--root', lroot, 'check']);
  eq('UI-PAL-3 a change of the list needs no version increase: the linkage check has nothing to say', '0|ui-linkage: OK (1 elements, 0 components)', `${lk.status}|${lk.stdout.trim()}`);
  // The normalisation that judges a duplicate is the one function of the class-ownership check.
  eq('UI-PAL-29 UI-WEB-560 the reader exports the normalisation: white space collapsed and trimmed, escapes decoded, a comment one space, nothing else folded', '.a .box > .Box', ent.normaliseSelector('  .a\t\n.\\62 ox/* c */>\n .Box '));
}

// ---- UI-PAL-22 to UI-PAL-27, UI-PAL-4, UI-PAL-6, UI-PAL-10, UI-PAL-11, UI-PAL-14, UI-PAL-15, UI-ENT-3, UI-ENT-4, UI-LNK-32: the optional key `dropStates` ---
{
  const root = tmp('ui-entities-drop-states');
  const pp = (dir, name) => `${dir}/design/${name}.json`;
  // An element with the states `names`, each with a sample of its own file.
  const withStates = (dir, names) => names.map((n) => { put(root, `${dir}/design/samples/${n}.html`, `<p>${n}</p>`); return { name: n, sample: `${dir}/design/samples/${n}.html` }; });
  const el = (id, over, names, lvl) => {
    const dir = lvl === 'block' ? BLOCK(id) : BASE(id);
    return (lvl === 'block' ? block : base)(root, id, 1, { states: withStates(dir, names), ...over });
  };
  // the chain: ROOT (four states, base state `hover`) <- DERIVED (drops two) <- CHILD (adds one) and AGAIN (declares a dropped name again)
  el('DS-ROOT', { base: 'hover' }, ['default', 'hover', 'focus', 'pressed']);
  el('DS-DERIVED', { extends: 'DS-ROOT@1', base: 'focus', dropStates: ['hover', 'pressed'] }, []);
  el('DS-CHILD', { extends: 'DS-DERIVED@1' }, ['active']);
  el('DS-AGAIN', { extends: 'DS-DERIVED@1' }, ['hover']);
  el('DS-REPLACE', { extends: 'DS-ROOT@1', base: 'focus', dropStates: ['hover'] }, ['focus']);
  el('DS-EMPTYDROP', { extends: 'DS-ROOT@1', dropStates: [] }, []);
  el('DS-NODROP', { extends: 'DS-ROOT@1' }, []);
  el('DS-BLOCKROOT', {}, ['default', 'pressed'], 'block');
  el('DS-BLOCKDROP', { extends: 'DS-BLOCKROOT@1', dropStates: ['pressed'] }, [], 'block');
  // a derived element that drops the state its base names as the base state, while it names another one itself
  el('DS-REBASED', { extends: 'DS-ROOT@1', base: 'default', dropStates: ['hover'] }, []);
  el('DS-OWNKEEP', { extends: 'DS-ROOT@1', base: 'default', dropStates: ['pressed'] }, []);
  // each malformed case of UI-PAL-23
  const bad = {
    'DS-NOEXT': [{ dropStates: ['hover'] }, ['default', 'hover']],
    'DS-NOEXTEMPTY': [{ dropStates: [] }, ['default']],
    'DS-STR': [{ extends: 'DS-ROOT@1', dropStates: 'hover' }, []],
    'DS-OBJ': [{ extends: 'DS-ROOT@1', dropStates: { hover: 1 } }, []],
    'DS-NULL': [{ extends: 'DS-ROOT@1', dropStates: null }, []],
    'DS-NUMENTRY': [{ extends: 'DS-ROOT@1', dropStates: [1] }, []],
    'DS-BADNAME': [{ extends: 'DS-ROOT@1', dropStates: ['Hover'] }, []],
    'DS-EMPTYNAME': [{ extends: 'DS-ROOT@1', dropStates: [''] }, []],
    'DS-REPEAT': [{ extends: 'DS-ROOT@1', base: 'default', dropStates: ['hover', 'hover'] }, []],
    'DS-DEFAULT': [{ extends: 'DS-ROOT@1', base: 'focus', dropStates: ['default'] }, []],
    'DS-BASESTATE': [{ extends: 'DS-ROOT@1', dropStates: ['hover'] }, []],
    'DS-OWNBASE': [{ extends: 'DS-ROOT@1', base: 'hover', dropStates: ['hover'] }, []],
    'DS-UNKNOWN': [{ extends: 'DS-ROOT@1', base: 'default', dropStates: ['ghost'] }, []],
    'DS-TWICE': [{ extends: 'DS-DERIVED@1', dropStates: ['hover'] }, []],
    'DS-ALSOOWN': [{ extends: 'DS-ROOT@1', base: 'default', dropStates: ['hover'] }, ['hover']],
  };
  for (const [id, [over, names]] of Object.entries(bad)) el(id, over, names);
  el('DS-UNDERBAD', { extends: 'DS-BASESTATE@1' }, []);
  // a base with no `default`, whose states a derived element drops all and replaces by none: the resolved states would be empty (UI-PAL-11)
  el('DS-NODEF', {}, ['hover', 'focus']);
  el('DS-ALLGONE', { extends: 'DS-NODEF@1', dropStates: ['hover', 'focus'] }, []);
  el('DS-ALLGONEOK', { extends: 'DS-NODEF@1', dropStates: ['hover', 'focus'] }, ['solo']);
  screen(root, 'with-drop', { dropStates: 'ignored' });
  layout(root, 'with-drop', { dropStates: 7 });
  const r = ent.discover(root);
  const palette = require(LINKAGE).readPalette(root);
  const states = (id) => (palette.elements.get(id).states || []).map((s) => s.name).join(' ');
  const code = (p) => r.problems.filter((x) => x.path === p).map((x) => x.code).join(',');
  const reason = (id) => r.problems.find((x) => x.path === pp(BASE(id), id.toLowerCase())).reason;
  const entry = (id) => r.entries.find((e) => e.id === id);
  eq('UI-PAL-22 UI-PAL-11 the resolved states are the base\'s minus the dropped names, in the order of the base', 'default focus', states('DS-DERIVED'));
  eq('UI-PAL-22 UI-PAL-4 the element that is extended keeps all its states', 'default hover focus pressed', states('DS-ROOT'));
  eq('UI-PAL-22 an own state is appended after the states that are left', 'default focus active', states('DS-CHILD'));
  eq('UI-PAL-27 a further element declares the dropped name again: an ordinary own state, appended as a new one', 'default focus hover', states('DS-AGAIN'));
  eq('UI-PAL-27 the state declared again has the sample of its own and none of the dropped one', `${BASE('DS-AGAIN')}/design/samples/hover.html`, palette.elements.get('DS-AGAIN').states.find((s) => s.name === 'hover').sample);
  eq('UI-PAL-27 UI-PAL-11 it is an own state of that element', 'hover', entry('DS-AGAIN').ownStates.map((s) => s.name).join(' '));
  eq('UI-PAL-22 UI-PAL-11 an own entry with the name of a state that is left replaces it in place; the others are appended', 'default focus pressed', states('DS-REPLACE'));
  eq('UI-PAL-11 the replacing own state carries its own sample', `${BASE('DS-REPLACE')}/design/samples/focus.html`, palette.elements.get('DS-REPLACE').states.find((s) => s.name === 'focus').sample);
  eq('UI-PAL-22 an element that only drops has no own state', '', entry('DS-DERIVED').ownStates.map((s) => s.name).join(' '));
  eq('UI-PAL-22 an empty array drops nothing', 'default hover focus pressed', states('DS-EMPTYDROP'));
  eq('UI-PAL-22 an absent key drops nothing', 'default hover focus pressed', states('DS-NODROP'));
  eq('UI-PAL-22 UI-PAL-4 a block drops an inherited state too', 'default', states('DS-BLOCKDROP'));
  eq('UI-PAL-22 the own spec keeps the list as written', 'hover pressed', entry('DS-DERIVED').own.dropStates.join(' '));
  eq('UI-PAL-22 an element without the key has an empty own list', '', entry('DS-ROOT').own.dropStates.join(' '));
  for (const id of ['DS-DERIVED', 'DS-CHILD', 'DS-AGAIN', 'DS-REPLACE', 'DS-EMPTYDROP', 'DS-NODROP', 'DS-BLOCKDROP', 'DS-REBASED', 'DS-OWNKEEP']) {
    eq(`UI-PAL-22 a valid use of the key makes no passport malformed (${id})`, '', r.problems.filter((x) => x.path.includes(`/${id.toLowerCase()}/`)).map((x) => `${x.code} ${x.reason}`).join('; '));
  }
  eq('UI-PAL-14 UI-PAL-22 the base state of a derived element is its own base', 'focus', entry('DS-DERIVED').base);
  eq('UI-PAL-14 UI-PAL-22 an element that drops the inherited base state and names another keeps the other', 'default', entry('DS-REBASED').base);
  eq('UI-PAL-14 an element that extends the dropping one takes the base state of the chain', 'focus', entry('DS-CHILD').base);
  eq('UI-PAL-14 an element that drops other states keeps the inherited base state', 'default', entry('DS-OWNKEEP').base);
  for (const id of Object.keys(bad)) eq(`UI-PAL-23 UI-ENT-4 the passport of ${id} is malformed`, 'malformed', code(pp(BASE(id), id.toLowerCase())));
  eq('UI-PAL-23 UI-ENT-3 a malformed element gets no resolved contract', 'null|null', [entry('DS-BASESTATE').states, entry('DS-NOEXT').states].map(String).join('|'));
  eq('UI-PAL-23 UI-ENT-4 a spec without extends: the reason says the key needs extends', '"dropStates" is allowed only in a spec with "extends": there is no inherited state to drop', reason('DS-NOEXT'));
  eq('UI-PAL-23 UI-ENT-4 an empty array without extends is malformed too', '"dropStates" is allowed only in a spec with "extends": there is no inherited state to drop', reason('DS-NOEXTEMPTY'));
  eq('UI-PAL-23 UI-ENT-4 a value that is no array', '"dropStates" must be an array of state names, got "hover"', reason('DS-STR'));
  eq('UI-PAL-23 UI-ENT-4 an entry that is no state name', '"dropStates" entry 1 must match [a-z0-9]+(-[a-z0-9]+)*', reason('DS-NUMENTRY'));
  eq('UI-PAL-23 UI-ENT-4 an entry spelled against UI-PAL-5', '"dropStates" entry "Hover" must match [a-z0-9]+(-[a-z0-9]+)*', reason('DS-BADNAME'));
  eq('UI-PAL-23 UI-ENT-4 a name listed twice', '"dropStates" entry "hover" is duplicated', reason('DS-REPEAT'));
  eq('UI-PAL-23 UI-ENT-4 the name default', '"dropStates" must not name "default"', reason('DS-DEFAULT'));
  eq('UI-PAL-23 UI-PAL-14 UI-ENT-4 the resolved base state, inherited down the chain', '"dropStates" names the base state "hover" of DS-BASESTATE', reason('DS-BASESTATE'));
  eq('UI-PAL-23 UI-PAL-15 UI-ENT-4 an own base that names a dropped state is the finding of a base that names a missing state', '"base" names the state "hover", which the resolved states of DS-OWNBASE do not declare', reason('DS-OWNBASE'));
  eq('UI-PAL-23 UI-ENT-4 a name that the extended element does not resolve is never ignored', '"dropStates" names the state "ghost", which the element extended by DS-UNKNOWN does not resolve', reason('DS-UNKNOWN'));
  eq('UI-PAL-23 UI-PAL-27 a state dropped higher in the chain cannot be dropped twice', '"dropStates" names the state "hover", which the element extended by DS-TWICE does not resolve', reason('DS-TWICE'));
  eq('UI-PAL-23 UI-ENT-4 a name that the own states also declare', '"dropStates" names "hover", which "states" also declares', reason('DS-ALSOOWN'));
  eq('UI-PAL-11 UI-PAL-22 UI-ENT-4 a derived element whose drops leave no resolved state is malformed', '"dropStates" leaves DS-ALLGONE no state: the resolved states must not be empty', reason('DS-ALLGONE'));
  eq('UI-PAL-11 UI-PAL-22 and one that drops every inherited state but declares one of its own is sound', 'solo', states('DS-ALLGONEOK'));
  eq('UI-PAL-23 UI-ENT-3 an element that extends a malformed one has no contract either', 'extends-missing', code(pp(BASE('DS-UNDERBAD'), 'ds-underbad')));
  const sl = r.problems.filter((x) => x.path.includes('/screens/') || x.path.includes('/layouts/'));
  check('UI-PAL-4 a screen passport and a layout passport define no such key: it is ignored, whatever its value', sl.length === 0, JSON.stringify(sl));
  // UI-PAL-23: the finding line of the check names the passport, the key and the reason
  const chk = run(LINKAGE, ['--root', root, 'check']);
  check('UI-PAL-23 the finding line of the check names the passport, the key and the reason', chk.stdout.includes(`${pp(BASE('DS-BASESTATE'), 'ds-basestate')}: "dropStates" names the base state "hover" of DS-BASESTATE`), chk.stdout);
  // UI-LNK-32 UI-PAL-24: the map lists the resolved states, so none that is dropped
  // the map refuses a project with a malformed passport, so it reads a project of the valid chain alone
  const root2 = tmp('ui-entities-drop-states-map');
  for (const rel of ['DS-ROOT', 'DS-DERIVED', 'DS-CHILD']) fs.cpSync(path.join(root, BASE(rel)), path.join(root2, BASE(rel)), { recursive: true });
  const map = JSON.parse(run(LINKAGE, ['--root', root2, 'map']).stdout);
  eq('UI-LNK-32 UI-PAL-24 the map lists no dropped state under the element', 'default focus', map.elements['DS-DERIVED'].states.map((s) => s.name).join(' '));
  eq('UI-LNK-32 UI-PAL-27 nor under an element that extends it', 'default focus active', map.elements['DS-CHILD'].states.map((s) => s.name).join(' '));
  // UI-PAL-25 UI-EST-35: the draft spec of a new element is judged by the same rules
  const draft = (over, names) => {
    const doc = { level: 'base', id: 'DS-DRAFT', version: 1, extends: 'DS-ROOT@1', sizes: [], variants: [], states: withStates('src/ui/base/controls/ds-draft', names), events: [], textSlots: [], styles: [`${BASE('DS-ROOT')}/design/ds-root.css`], ...over };
    for (const k of Object.keys(doc)) if (doc[k] === undefined) delete doc[k];
    const parsed = ent.parsePassport(root, fs.realpathSync(root), JSON.stringify(doc), undefined);
    return parsed.reason ? { reason: parsed.reason } : require(LINKAGE).resolveDraft(palette, parsed.level, parsed.own);
  };
  const okDraft = draft({ base: 'default', dropStates: ['hover', 'pressed'] }, ['extra']);
  eq('UI-PAL-25 UI-PAL-22 a draft drops inherited states like the reader does', 'default focus extra', (okDraft.element.states || []).map((s) => s.name).join(' '));
  eq('UI-PAL-25 a draft that extends nothing may not drop', '"dropStates" is allowed only in a spec with "extends": there is no inherited state to drop', draft({ extends: undefined, dropStates: ['hover'] }, ['default']).reason);
  eq('UI-PAL-25 a draft that drops the resolved base state is malformed', '"dropStates" names the base state "hover" of DS-DRAFT', draft({ dropStates: ['hover'] }, []).reason);
  eq('UI-PAL-25 a draft that drops a name the base does not resolve is malformed', '"dropStates" names the state "ghost", which the element extended by DS-DRAFT does not resolve', draft({ base: 'default', dropStates: ['ghost'] }, []).reason);
  eq('UI-PAL-25 a draft that drops and declares one name is malformed', '"dropStates" names "focus", which "states" also declares', draft({ base: 'default', dropStates: ['focus'] }, ['focus']).reason);
  eq('UI-PAL-25 a draft whose own base names a dropped state is malformed', '"base" names the state "hover", which the resolved states of DS-DRAFT do not declare', draft({ base: 'hover', dropStates: ['hover'] }, []).reason);
  // the draft that extends a base with no `default`: dropping every state leaves none (UI-PAL-11, UI-PAL-23)
  const emptyDraft = draft({ extends: 'DS-NODEF@1', dropStates: ['hover', 'focus'] }, []);
  eq('UI-PAL-25 UI-PAL-23 a draft whose drops leave no resolved state and that declares none is malformed', '"dropStates" leaves DS-DRAFT no state: the resolved states must not be empty', emptyDraft.reason);
  const soloDraft = draft({ extends: 'DS-NODEF@1', dropStates: ['hover', 'focus'] }, ['solo']);
  eq('UI-PAL-25 UI-PAL-23 the same drops with one own state of the draft are sound', 'solo', (soloDraft.element.states || []).map((s) => s.name).join(' '));
  eq('UI-PAL-26 a draft leaves the palette alone', 'default hover focus pressed', states('DS-ROOT'));
}

// ---- UI-DSG-94, UI-DSG-95, UI-PAL-4, UI-PAL-10, UI-PAL-11: the text of the layer about `dropStates` ---------------------------------------------------
{
  const text = fs.readFileSync(path.join(repo, 'stack', 'ui', 'palette.md'), 'utf8');
  const bullet = text.split('\n').find((l) => l.startsWith('* `dropStates`: **when to use it')) || '';
  const keyBullet = text.split('\n').find((l) => l.startsWith('* `dropStates` (optional')) || '';
  check('UI-DSG-94 the text says a derived element lists the inherited states it genuinely does not have', /genuinely does not have/.test(bullet) && /never renders/.test(bullet), bullet);
  check('UI-DSG-94 UI-WEB-99 it says the element then needs no sample for it (MISSING-SAMPLE) and no difference from another state (EMBED-STATE-INDISTINCT)', /`MISSING-SAMPLE`/.test(bullet) && /`EMBED-STATE-INDISTINCT`/.test(bullet), bullet);
  check('UI-DSG-94 UI-PAL-27 it says the state is gone from every element that extends it unless a further element declares it again with a sample of its own', /every element extending it/.test(bullet) && /declares a state of that name again/.test(bullet) && /own sample/.test(bullet), bullet);
  check('UI-DSG-95 it says the key is never a way to silence a finding for a look the element has, and what to do instead', /never a way to silence a finding/.test(bullet) && /sample of its own/.test(bullet) && /no instance owns/.test(bullet), bullet);
  check('UI-DSG-95 UI-WEB-441 it says an instance that names a dropped state is EMBED-UNKNOWN-STATE', /`EMBED-UNKNOWN-STATE`/.test(bullet), bullet);
  check('UI-DSG-95 UI-PAL-23 the key bullet lists what makes it malformed: no extends, no array of names, a repeated name, default, the base state, a name the base does not resolve, a name declared by the element', ['no `extends`', 'repeated', '`default`', 'resolved base state', 'no resolved state', 'also declared'].every((w) => keyBullet.includes(w)), keyBullet);
  check('UI-PAL-4 UI-PAL-10 the section on inheritance no longer says an inherited entry cannot be removed', !/There is no syntax to remove an inherited entry/.test(text) && /only inherited entry that can be removed is a state, with `dropStates`/.test(text));
  check('UI-PAL-11 the section on inheritance says the inherited states are the base\'s without the dropped names', /inherited ones are the base's resolved states without the names in the own `dropStates`/.test(text));
  check('UI-PAL-24 it says the screenshot and accessibility enumeration covers no state that the element drops', /every resolved state, so no state that the element drops/.test(text));
}

// ---- UI-PAL-31, UI-PAL-32, UI-PAL-33, UI-WA-59: the key `emulatesFocus` -----------------------------------------------------------------
{
  const root = tmp('ui-entities-emulates-focus');
  const pp = (dir, name) => `${dir}/design/${name}.json`;
  const states = (id, list) => list.map(([name, extra]) => ({ name, sample: `${BASE(id)}/design/samples/default.html`, ...extra }));
  const el = (id, over, list) => base(root, id, 1, { ...over, states: states(id, list) });
  el('DS-KEY', {}, [['default'], ['focus', { emulatesFocus: true }]]);
  el('DS-NOKEY', {}, [['default'], ['focus']]);
  el('DS-FALSE', {}, [['default'], ['focus', { emulatesFocus: false }]]);
  el('DS-STRING', {}, [['default'], ['focus', { emulatesFocus: 'true' }]]);
  el('DS-ONE', {}, [['default'], ['focus', { emulatesFocus: 1 }]]);
  el('DS-ALL', {}, [['default', { emulatesFocus: true }], ['focus', { emulatesFocus: true }]]);
  el('DS-INHERIT', { extends: 'DS-KEY@1' }, []);
  el('DS-REPLACE', { extends: 'DS-KEY@1' }, [['focus']]);
  el('DS-ADD', { extends: 'DS-KEY@1' }, [['pressed', { emulatesFocus: true }]]);
  el('DS-ONLYKEY', { extends: 'DS-KEY@1', dropStates: ['focus'] }, [['default', { emulatesFocus: true }]]);
  el('DS-REST', {}, [['rest'], ['focus', { emulatesFocus: true }]]);
  el('DS-DROPPED', { extends: 'DS-REST@1', dropStates: ['rest'] }, []);
  el('DS-DROPREST', { extends: 'DS-NOKEY@1', dropStates: ['focus'] }, [['default', { emulatesFocus: true }]]);
  screen(root, 'home', { states: [{ name: 'default', sample: `${SCREEN('home')}/design/samples/default.html`, emulatesFocus: false }] });
  const r = ent.discover(root);
  const reasonOf = (id) => (r.problems.find((x) => x.path === pp(BASE(id), id.toLowerCase())) || {}).reason || '';
  const entry = (id) => r.entries.find((e) => e.id === id);
  const flags = (id) => entry(id).states.map((s) => `${s.name}:${s.emulatesFocus === true}`).join(' ');
  eq('UI-PAL-31 the key is carried by its state', 'default:false focus:true', flags('DS-KEY'));
  eq('UI-PAL-31 a state named focus without the key is an ordinary state, with no key added', '{"name":"focus"}', JSON.stringify({ ...entry('DS-NOKEY').states[1], sample: undefined }));
  eq('UI-PAL-31 the key is inherited with its state', 'default:false focus:true', flags('DS-INHERIT'));
  eq('UI-PAL-31 an own state that replaces an inherited one carries only its own keys', 'default:false focus:false', flags('DS-REPLACE'));
  eq('UI-PAL-31 UI-PAL-32 an own state may carry it beside inherited ones', 'default:false focus:true pressed:true', flags('DS-ADD'));
  for (const [id, shown] of [['DS-FALSE', 'false'], ['DS-STRING', '"true"'], ['DS-ONE', '1']]) {
    check(`UI-PAL-32 ${shown} is malformed, naming the key and the value`, reasonOf(id).includes('key "emulatesFocus"') && reasonOf(id).includes(`got ${shown}`), reasonOf(id));
    eq(`UI-PAL-32 ${id} gets no resolved contract`, null, entry(id).states);
  }
  for (const id of ['DS-ALL', 'DS-ONLYKEY', 'DS-DROPPED', 'DS-DROPREST']) {
    check(`UI-PAL-32 ${id}: the key on every resolved state is malformed`, reasonOf(id).includes('stands on every state'), reasonOf(id));
    eq(`UI-PAL-32 ${id} gets no resolved contract`, null, entry(id).states);
  }
  eq('UI-PAL-31 a screen passport defines no such key, so no value of it is judged', 0, r.problems.filter((x) => x.path.includes('/screens/')).length);

  const chk = run(LINKAGE, ['--root', root, 'check']);
  eq('UI-PAL-33 the linkage check calls exactly the refused passports MALFORMED', 'ds-all ds-dropped ds-droprest ds-false ds-one ds-onlykey ds-string',
    chk.stdout.split('\n').filter((l) => l.startsWith('MALFORMED ')).map((l) => l.split(':')[0].split('/').pop().replace('.json', '')).sort().join(' '));

  const palette = require(LINKAGE).readPalette(root);
  const draft = (over, list) => {
    const doc = { level: 'base', id: 'DS-DRAFT', version: 1, sizes: [], variants: [], states: states('DS-KEY', list), events: [], textSlots: [], styles: [`${BASE('DS-KEY')}/design/ds-key.css`], ...over };
    const parsed = ent.parsePassport(root, fs.realpathSync(root), JSON.stringify(doc), undefined);
    return parsed.reason ? { reason: parsed.reason } : require(LINKAGE).resolveDraft(palette, parsed.level, parsed.own);
  };
  check('UI-PAL-33 UI-EST-35 a draft with another value is refused', (draft({}, [['default'], ['focus', { emulatesFocus: false }]]).reason || '').includes('emulatesFocus'), '');
  check('UI-PAL-33 UI-EST-35 a draft with the key on every state is refused', (draft({}, [['focus', { emulatesFocus: true }]]).reason || '').includes('every state'), '');
  check('UI-PAL-33 UI-EST-35 a draft that extends is judged on its resolved states', (draft({ extends: 'DS-REST@1', dropStates: ['rest'] }, []).reason || '').includes('every state'), '');
  eq('UI-PAL-33 UI-EST-35 a draft with the key on one own state is accepted', true, draft({}, [['default'], ['focus', { emulatesFocus: true }]]).element !== undefined);

  // UI-PAL-32: the rule judges the states with a visual only (UI-PAL-34).
  {
    const nv = tmp('ui-entities-emulates-focus-no-visual');
    const on = { emulatesFocus: true };
    const none = { noVisual: true, sample: undefined };
    const make = (id, over, list) => base(nv, id, 1, { ...over, states: states(id, list) });
    make('DS-VISALL', {}, [['default', on], ['focus', on], ['hidden', none]]);
    make('DS-VISONE', {}, [['default'], ['focus', on], ['hidden', none]]);
    make('DS-NOVIS', {}, [['hidden', { ...none, ...on }], ['gone', { ...none, ...on }]]);
    make('DS-HIDBASE', {}, [['default'], ['focus', on], ['hidden', none]]);
    make('DS-VISDROP', { extends: 'DS-HIDBASE@1' }, [['default', on]]);
    make('DS-VISKEEP', { extends: 'DS-HIDBASE@1' }, []);
    const found = ent.discover(nv);
    const why = (id) => (found.problems.find((x) => x.path === pp(BASE(id), id.toLowerCase())) || {}).reason || '';
    for (const [id, what] of [['DS-VISALL', 'every state with a visual carries the key, one state has none'], ['DS-VISDROP', 'an own state with the key replaces the only inherited one without it, the inherited hidden state stays']]) {
      check(`UI-PAL-32 ${id}: ${what}: malformed`, why(id).includes('stands on every state with a visual'), why(id));
      eq(`UI-PAL-32 ${id} gets no resolved contract`, null, found.entries.find((e) => e.id === id).states);
    }
    for (const id of ['DS-VISONE', 'DS-HIDBASE', 'DS-VISKEEP']) eq(`UI-PAL-32 ${id}: one state with a visual lacks the key: accepted`, '', why(id));
    check('UI-PAL-32 an element with no state that has a visual is not judged by this rule, only by that of noVisual', why('DS-NOVIS').includes('"noVisual" is on every state') && !why('DS-NOVIS').includes('emulatesFocus'), why('DS-NOVIS'));
    const read = require(LINKAGE).readPalette(nv);
    const drafted = (over, list) => {
      const doc = { level: 'base', id: 'DS-DRAFT', version: 1, sizes: [], variants: [], states: states('DS-VISONE', list), events: [], textSlots: [], styles: [`${BASE('DS-VISONE')}/design/ds-visone.css`], ...over };
      const parsed = ent.parsePassport(nv, fs.realpathSync(nv), JSON.stringify(doc), undefined);
      return parsed.reason ? { reason: parsed.reason } : require(LINKAGE).resolveDraft(read, parsed.level, parsed.own);
    };
    check('UI-PAL-33 UI-EST-35 a draft judges the states with a visual only', (drafted({}, [['focus', on], ['hidden', none]]).reason || '').includes('every state with a visual'), '');
    check('UI-PAL-33 UI-EST-35 and so does a draft that extends', (drafted({ extends: 'DS-HIDBASE@1' }, [['default', on]]).reason || '').includes('every state with a visual'), '');
  }

  const text = fs.readFileSync(path.join(repo, 'stack', 'ui', 'palette.md'), 'utf8');
  const bullet = text.split('\n').find((l) => l.startsWith('* `emulatesFocus`')) || '';
  check('UI-WA-59 the text tells the Designer and the Coder when to set the key and when never to', ['the Designer and the Coder', 'class or other static styling', 'not by real focus', 'Never set it on a state whose look comes from real focus', 'never to silence a finding', 'every state with a visual'].every((w) => bullet.includes(w)), bullet);
}

finish('the entity discovery of stack/ui (levels per path, per-level passports, extends within one level, problem codes, the old-layout error, the own lists of custom properties and root tags)');
