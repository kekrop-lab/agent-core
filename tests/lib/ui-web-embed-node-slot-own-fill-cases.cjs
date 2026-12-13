// tests/lib/ui-web-embed-node-slot-own-fill-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the node slot inside an own fill of a nested instance
// (Task #1354; facts UI-WEB-493 to UI-WEB-498, UI-DSG-113, UI-DSG-114, and the facts they edit, named in the label of each case: UI-WEB-175, UI-WEB-179,
// UI-WEB-190, UI-WEB-193, UI-WEB-197, UI-WEB-204, UI-WEB-471, UI-WEB-472, UI-WEB-473, UI-WEB-475, UI-WEB-476, UI-WEB-485 to UI-WEB-491): `data-ds-slot="<name>"` on
// the root of an instance nested inside the fill of a slot of another nested instance that is no mark of the element (closed explicitly, closed
// implicitly, or a name recorded on several nodes) is a node slot of the element, told by its node: an instance of the element fills it with one element of
// its own at that place, `refresh` keeps it, `check` accepts it, `convert` matches a copy with another element there and writes the record. The cases are
// the form in three kinds of own fill, the fill and what `refresh` and `check` do with it, the parent of the instance in it, one name at two places,
// `convert`, a record that is no node slot and is no mark of X,the neutral form of two states, the samples and copies that keep what they were, and the
// text the layer gives the Designer. The fixture is a project of neutral elements (three values, a grid and a cluster that pass a slot, a row that embeds
// them, a page); no Storybook, no browser. The command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page');
const ROWS = SAMPLE('row');
// The file the instances under test stand in is a screen: the sample of a screen has no own element, so no instance there is read as one nested in the
// sample of an element, and what is judged is the instance and the fill as the files hold them. The page is the sample of an element (UI-WEB-493 applies
// to what an element embeds), used in its own cases below.
const SCREEN_DIR = 'src/features/main/screens/home';
const HOST = `${SCREEN_DIR}/design/samples/default.html`;

function passport(id, dir, states) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}

// The elements: a value A and a value B with a text mark on the root, a value C that marks a slot of its root, a grid and a cluster that pass a slot.
const VALA = '<b data-ds="DS-VALA@1" class="vala" data-ds-text="atext">A</b>\n';
const VALB = '<i data-ds="DS-VALB@1" class="valb" data-ds-text="label">B</i>\n';
const VALC = '<u data-ds="DS-VALC@1" class="valc" data-ds-slot="total">C</u>\n';
const GRID = '<div data-ds="DS-GRID@1" class="grid" data-ds-slot="slot-1"></div>\n';
const CLUSTER = '<div data-ds="DS-CLUSTER@1" class="cluster" data-ds-slot="slot-1"></div>\n';
// The instance of the value A as the expansion writes it: `rec` is the record of a node slot that the sample of the row keeps on it.
const a = (rec = '', text = 'A') => `<b data-ds="DS-VALA@1" class="vala" data-ds-state="default"${rec}>${text}</b>`;
const b = (attrs = '', text = 'B') => `<i data-ds="DS-VALB@1" class="valb" data-ds-state="default"${attrs}>${text}</i>`;
const NODE = ' data-ds-slot="total"';
const DEFAULT_NODE = a();
const KEEP = '<em class="keep">k</em>';
// A grid with the slot `slot-1` closed explicitly or not, and a cluster, as the expansion writes their instances; the copies of both.
const grid = (inner, closed) => `<div data-ds="DS-GRID@1" class="grid" data-ds-state="default" data-ds-slot="slot-1"${closed ? ' data-ds-closed-slot="slot-1"' : ''}>${inner}</div>`;
const cluster = (inner) => `<div data-ds="DS-CLUSTER@1" class="cluster" data-ds-state="default" data-ds-slot="slot-1">${inner}</div>`;
const gridCopy = (inner) => `<div data-ds="DS-GRID@1" class="grid">${inner}</div>`;
const clusterCopy = (inner) => `<div data-ds="DS-CLUSTER@1" class="cluster">${inner}</div>`;
// The three kinds of own fill (UI-WEB-471): the fill of a closed slot, the fill of a slot inside a closed fill (closed implicitly), the fill of a slot
// whose name is recorded on two nodes. `into(y)` is the fill that holds the node `y`, `copy(y)` the copies the same; `n` is what `check` counts for a row
// with the default node (`n2` with two states of the row), `nested` the elements of the copies that `convert` converts before the row.
const SHAPES = {
  'a fill closed explicitly': { n: 4, n2: 6, nested: ['DS-GRID'], into: (y) => grid(y, true), copy: (y) => gridCopy(y) },
  'a fill closed implicitly': { n: 6, n2: 9, nested: ['DS-GRID', 'DS-CLUSTER'], into: (y) => grid(cluster(y), true), copy: (y) => gridCopy(clusterCopy(y)) },
  'a slot name recorded on two nodes': { n: 5, n2: 8, nested: ['DS-GRID', 'DS-GRID'], into: (y) => grid(y, false) + grid(KEEP, false), copy: (y) => gridCopy(y) + gridCopy(KEEP) },
};
// The fourth kind: a slot name that the row marks on its own markup. The row slot holds the name, so the slot of the grid is no mark and its fill is own;
// `sample` tells the sample of the row (the row slot is marked there) from an instance (the unfilled row slot is written with no record).
const MARKED = 'a slot name marked on the own markup of the row';
const ALL_SHAPES = { ...SHAPES, [MARKED]: { n: 4, n2: 6, into: (y, sample = false) => grid(y, false) + `<em class="row__extra"${sample ? ' data-ds-slot="slot-1"' : ''}></em>` } };
const rowS = (inner) => `<div data-ds="DS-ROW@1" class="row"><span class="row__name" data-ds-text="name">Name</span>${inner}</div>\n`;
const inst = (inner, name = 'Name') => `<div data-ds="DS-ROW@1" class="row" data-ds-state="default"><span class="row__name">${name}</span>${inner}</div>`;
const copyOf = (inner, name = 'Name') => `<div data-ds="DS-ROW@1" class="row"><span class="row__name">${name}</span>${inner}</div>`;
const host = (...lines) => `<div class="screen">\n${lines.map((l) => `  ${l}`).join('\n')}\n</div>\n`;
const pageOf = (...lines) => `<main data-ds="DS-PAGE@1" class="page">\n${lines.map((l) => `  ${l}`).join('\n')}\n</main>\n`;

function project(elements, screen) {
  const root = tmp('ui-web-embed-node-slot-own-fill');
  for (const [dir, id, states] of elements) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), Object.keys(states)));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    for (const [name, text] of Object.entries(states)) put(root, SAMPLE(dir, name), text);
  }
  put(root, '.claude/ui-web.json', {});
  if (screen !== undefined) {
    put(root, `${SCREEN_DIR}/design/home.json`, { level: 'screen', route: '/', layout: 'main', builtFrom: ['DS-PAGE'], states: [{ name: 'default', sample: HOST }] });
    put(root, HOST, screen);
    put(root, 'src/app/layouts/main/design/main.json', { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: 'src/app/layouts/main/design/samples/default.html' }] });
    put(root, 'src/app/layouts/main/design/samples/default.html', '<div class="layout"><i>x</i></div>\n');
  }
  return root;
}
const ELEMENTS = [
  ['vala', 'DS-VALA', { default: VALA }], ['valb', 'DS-VALB', { default: VALB }], ['valc', 'DS-VALC', { default: VALC }],
  ['grid', 'DS-GRID', { default: GRID }], ['cluster', 'DS-CLUSTER', { default: CLUSTER }],
];
// The usual fixture: the values, the grid and the cluster, the row with `rowSample` (a text or {state: text}), an empty page and a screen with `screen`.
const base = (rowSample, screen) => project([...ELEMENTS, ['row', 'DS-ROW', typeof rowSample === 'string' ? { default: rowSample } : rowSample], ['page', 'DS-PAGE', { default: pageOf() }]], screen);
// The same with the instances in the sample of the page, an element that embeds them (UI-WEB-493 for the sample of the page).
const basePage = (rowSample, pageSample) => project([...ELEMENTS, ['row', 'DS-ROW', typeof rowSample === 'string' ? { default: rowSample } : rowSample], ['page', 'DS-PAGE', { default: pageSample }]]);

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function exec(root, command, ...extra) {
  try {
    const r = await embed.run(embed.parseArgs([command, '--root', root, ...extra]));
    return { code: r.code, lines: r.lines };
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, lines: [e.message] };
    throw e;
  }
}
// What `convert` writes for the fill of a node slot is `data-ds-fill` (UI-WEB-531): the expectation of a converted instance names the fill by it, whatever form the
// helpers of the fixture write for the instances that the cases read as input (the v2.60.0 form, still read: UI-WEB-527).
const wrote = (t) => t.replace(/ data-ds-slot="total"/g, ' data-ds-fill="total"');
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
const OK = (n, u = 0) => `0 ui-web-embed: OK (${n} checked, ${u} unmarked)`;
const REF = (r, u) => `0 ui-web-embed: OK (${r} refreshed, ${u} unchanged)`;
const SUMMARY = (e, c, u, am) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${am} ambiguous`;
const COPIES = (ids) => ids.map((id) => `CONVERT-COPY ${HOST}:2 ${id} default`).sort();
const CONVERTED = (ids) => `0 ${[...COPIES(ids), SUMMARY(0, ids.length, 0, 0)].join('|')}`;
const nodeLines = (r) => r.lines.filter((l) => l.startsWith('EMBED-NODE-SLOT ')).join('|');
const unmatched = (r) => r.lines.filter((l) => l.startsWith('CONVERT-UNMATCHED')).join('|');
const marks = (r) => r.lines.filter((l) => l.startsWith('CONVERT-MARK')).join('|');

(async () => {
  // ---- UI-WEB-493, UI-WEB-485, UI-WEB-498: the form in each kind of own fill, the default node, nothing to rewrite ---------------------------------------
  for (const [kind, shape] of Object.entries(ALL_SHAPES)) {
    const row = rowS(shape.into(a(NODE), true));
    const ok = base(row, host(inst(shape.into(DEFAULT_NODE))));
    eq(`UI-WEB-493 UI-WEB-485 a data-ds-slot on the root of a nested instance inside an own fill (${kind}) whose element marks no such slot is a node slot: the sample is valid and an instance with the default node is clean`, OK(shape.n), sum(await exec(ok, 'check')));
    eq(`UI-WEB-493 UI-WEB-487 the default node is written by its own element without the record (${kind}): refresh changes nothing`, REF(0, shape.n), sum(await exec(ok, 'refresh')));
    eq(`UI-WEB-493 and the page is untouched (${kind})`, host(inst(shape.into(DEFAULT_NODE))), read(ok, HOST));
    // The instance that holds no element at the place has the default node; a stale default is drift of the row and of the instance in it.
    const stale = base(row, host(inst(shape.into(a('', 'OLD')))));
    eq(`UI-WEB-493 UI-WEB-487 UI-WEB-161 an instance whose default node differs from the expansion is drift (${kind})`, `1 EMBED-DRIFT ${HOST}:2 DS-ROW default|EMBED-DRIFT ${HOST}:2 DS-VALA default`, sum(await exec(stale, 'check')));
    await exec(stale, 'refresh');
    eq(`UI-WEB-493 UI-WEB-487 refresh writes the default node over it, with no record of the slot (${kind})`, host(inst(shape.into(DEFAULT_NODE))), read(stale, HOST));
    // The nested instance in the sample is judged against its own element, the record kept where the expansion writes it.
    const old = base(rowS(shape.into(a(NODE, 'OLD'), true)), host(inst(shape.into(DEFAULT_NODE))));
    eq(`UI-WEB-493 UI-WEB-485 UI-WEB-161 the nested instance in the sample drifts as any nested instance does (${kind})`, `1 EMBED-DRIFT ${ROWS}:1 DS-VALA default`, sum(await exec(old, 'check')));
    await exec(old, 'refresh');
    eq(`UI-WEB-493 UI-WEB-178 refresh rewrites it and keeps the record of the slot after the state (${kind})`, row, read(old, ROWS));
  }

  // ---- UI-WEB-494, UI-WEB-486: the fill --------------------------------------------------------------------------------------------------------------
  for (const [kind, shape] of Object.entries(ALL_SHAPES)) {
    const row = rowS(shape.into(a(NODE), true));
    const fill = inst(shape.into(b(NODE)));
    const root = base(row, host(fill));
    eq(`UI-WEB-494 UI-WEB-486 an instance of another element at the place with the record is the fill (${kind}): check is clean, the instance in it judged on its own`, OK(shape.n), sum(await exec(root, 'check')));
    eq(`UI-WEB-494 UI-WEB-487 refresh keeps the fill as written (${kind}): nothing is rewritten`, REF(0, shape.n), sum(await exec(root, 'refresh')));
    eq(`UI-WEB-494 the page is untouched (${kind})`, host(fill), read(root, HOST));
    // Plain markup is a fill too, with no wrapper; the instances in it are judged on their own and the markup around them is kept.
    const plain = base(row, host(inst(shape.into('<em class="x" data-ds-slot="total">P</em>'))));
    eq(`UI-WEB-494 UI-WEB-486 plain markup with the record is a fill (${kind}): check is clean, and the instance of the default node is gone from the count`, OK(shape.n - 1), sum(await exec(plain, 'check')));
    const wrap = base(row, host(inst(shape.into(`<em class="x" data-ds-slot="total">${b('', 'STALE')}</em>`))));
    eq(`UI-WEB-494 UI-WEB-190 an instance inside a plain fill is judged on its own: it is the drift, not the row (${kind})`, `1 EMBED-DRIFT ${HOST}:2 DS-VALB default`, sum(await exec(wrap, 'check')));
    await exec(wrap, 'refresh');
    eq(`UI-WEB-494 refresh rewrites the instance in the fill and keeps the markup around it as written (${kind})`, host(inst(shape.into(`<em class="x" data-ds-slot="total">${b('')}</em>`))), read(wrap, HOST));
    // A stale instance that is the fill is rewritten by refresh and keeps the record of the slot at the place of UI-WEB-178.
    const early = base(row, host(inst(shape.into('<i data-ds="DS-VALB@1" class="valb" data-ds-state="default" data-ds-slot="total" data-ds-text="label">Z</i>'))));
    eq(`UI-WEB-494 UI-WEB-178 a fill that is an instance with a record of its own, the record of the slot before the text entries, is drift of that instance (${kind})`, `1 EMBED-DRIFT ${HOST}:2 DS-VALB default`, sum(await exec(early, 'check')));
    await exec(early, 'refresh');
    eq(`UI-WEB-494 UI-WEB-178 refresh writes the record after the state and the text entries, the value kept (${kind})`, host(inst(shape.into('<i data-ds="DS-VALB@1" class="valb" data-ds-state="default" data-ds-text="label" data-ds-slot="total">Z</i>'))), read(early, HOST));
    eq(`UI-WEB-494 and a second refresh changes nothing (${kind})`, REF(0, shape.n), sum(await exec(early, 'refresh')));
    // An element at the place that lost the attribute fills nothing: it is drift, and refresh writes the default node over it.
    const lost = base(row, host(inst(shape.into(b()))));
    eq(`UI-WEB-494 UI-WEB-487 an instance whose element at the place has lost the attribute is drift (${kind})`, `1 EMBED-DRIFT ${HOST}:2 DS-ROW default`, sum(await exec(lost, 'check')));
    await exec(lost, 'refresh');
    eq(`UI-WEB-494 UI-WEB-487 refresh writes the default node over the element (${kind})`, host(inst(shape.into(DEFAULT_NODE))), read(lost, HOST));
    // An element at the place that carries another name fills nothing either: the name is the record of the slot, so the default node is written over it.
    const other = base(row, host(inst(shape.into(b(' data-ds-slot="other"')))));
    eq(`UI-WEB-494 UI-WEB-487 an instance whose element at the place carries another name is drift (${kind})`, `1 EMBED-DRIFT ${HOST}:2 DS-ROW default`, sum(await exec(other, 'check')).split('|')[0]);
    await exec(other, 'refresh');
    eq(`UI-WEB-494 UI-WEB-487 refresh writes the default node over it (${kind})`, host(inst(shape.into(DEFAULT_NODE))), read(other, HOST));
    // The element with another name is no fill, so the row is not its parent: the nested instance whose slot holds it is, and a class that only the row owns is foreign there.
    if (kind === 'a fill closed implicitly') {
      const strayClass = base(row, host(inst(shape.into('<i data-ds="DS-VALB@1" class="valb row__name" data-ds-state="default" data-ds-class="row__name" data-ds-slot="other">B</i>'))));
      eq(`UI-WEB-494 UI-WEB-179 the instance that has another name is no fill of the row, so the cluster is its parent (${kind})`, `1 EMBED-DRIFT ${HOST}:2 DS-ROW default|EMBED-FOREIGN-CLASS ${HOST}:2 DS-VALB default row__name|EMBED-NO-SLOT ${HOST}:2 DS-VALB default other`, sum(await exec(strayClass, 'check')));
    }
    // A stale row and a stale instance in the fill: the row is written from its sample and the fill is the element of the instance as it was refreshed.
    {
      const tailed = rowS(shape.into(a(NODE), true) + '<span class="row__tail">tail</span>');
      const stale = (tail, f) => host(inst(shape.into(f) + `<span class="row__tail">${tail}</span>`));
      const root = base(tailed, stale('old', `<i data-ds="DS-VALB@1" class="valb" data-ds-state="default" data-ds-slot="total" data-ds-text="label">Z</i>`));
      await exec(root, 'refresh');
      eq(`UI-WEB-494 UI-WEB-178 UI-WEB-190 refresh of a stale row keeps the fill as the instances in it were refreshed (${kind})`, stale('tail', '<i data-ds="DS-VALB@1" class="valb" data-ds-state="default" data-ds-text="label" data-ds-slot="total">Z</i>'), read(root, HOST));
      eq(`UI-WEB-494 and the result is clean (${kind})`, OK(shape.n), sum(await exec(root, 'check')));
    }
    // An unmarked copy is a fill too: check counts it as unmarked, and refresh reports it as it does a copy in any fill.
    const copy = inst(shape.into('<i data-ds="DS-VALB@1" class="valb" data-ds-slot="total">B</i>'));
    const rc = base(row, host(copy));
    eq(`UI-WEB-494 UI-WEB-193 an unmarked copy with the record is a fill (${kind}): check finds no drift at the record`, OK(shape.n - 1, 1), sum(await exec(rc, 'check')));
    eq(`UI-WEB-494 refresh reports the copy as it does a copy in any fill and leaves the page as written (${kind})`, `1 EMBED-NO-STATE ${HOST}:2 DS-VALB|${host(copy)}`, `${sum(await exec(rc, 'refresh'))}|${read(rc, HOST)}`);
    // A fill that is an instance of an element which marks the name itself would carry one attribute for two slots.
    const same = base(row, host(inst(shape.into('<u data-ds="DS-VALC@1" class="valc" data-ds-state="default" data-ds-slot="total">C</u>'))));
    eq(`UI-WEB-494 UI-WEB-491 a fill that is an instance of an element that marks the same name as its own slot is EMBED-NO-SLOT at the row (${kind})`, `1 EMBED-NO-SLOT ${HOST}:2 DS-ROW default total`, sum(await exec(same, 'check')));
    // The parent of the instance in the fill is the row (UI-WEB-179), not the grid or the cluster whose slot holds the place.
    const own = base(row, host(inst(shape.into('<i data-ds="DS-VALB@1" class="valb row__name" data-ds-state="default" data-ds-class="row__name" data-ds-slot="total">B</i>'))));
    eq(`UI-WEB-494 UI-WEB-179 a class that the row owns is a parent class of the instance in the fill (${kind})`, OK(shape.n), sum(await exec(own, 'check')));
    const foreign = base(row, host(inst(shape.into('<i data-ds="DS-VALB@1" class="valb nothere" data-ds-state="default" data-ds-class="nothere" data-ds-slot="total">B</i>'))));
    eq(`UI-WEB-494 UI-WEB-179 a class that the row does not own is EMBED-FOREIGN-CLASS at the instance in the fill (${kind})`, `1 EMBED-FOREIGN-CLASS ${HOST}:2 DS-VALB default nothere`, sum(await exec(foreign, 'check')));
  }

  // ---- UI-WEB-493, UI-WEB-494: the instance stands in the sample of an element, and the own fill lies in a slot that the instance fills ------------------------
  for (const [kind, shape] of Object.entries(ALL_SHAPES)) {
    const row = rowS(shape.into(a(NODE), true));
    const root = basePage(row, pageOf(inst(shape.into(b(NODE)))));
    eq(`UI-WEB-493 UI-WEB-494 the instance with the fill stands in the sample of an element that embeds it (${kind}): clean, and refresh changes nothing`, `${OK(shape.n)}|${REF(0, shape.n)}|${pageOf(inst(shape.into(b(NODE))))}`, `${sum(await exec(root, 'check'))}|${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
  }
  {
    // The content of a slot that the instance fills is no own fill of the row, even where it holds the same nodes as the sample: a node slot of the row stands
    // in the content that the row does not fill itself.
    const body = (inner, rec) => `<div class="row__body"${rec}>${inner}</div>`;
    const shape = SHAPES['a fill closed explicitly'];
    const row = rowS(body(shape.into(a(NODE)), ' data-ds-slot="body"'));
    const bodyInst = (inner, rec = '') => inst(body(inner, rec));
    const unfilled = base(row, host(bodyInst(shape.into(DEFAULT_NODE))));
    eq('UI-WEB-493 UI-WEB-494 a node slot inside the default content of a slot of the row is a node slot of the row while the row fills nothing there', `${OK(4)}|${REF(0, 4)}`, `${sum(await exec(unfilled, 'check'))}|${sum(await exec(unfilled, 'refresh'))}`);
    const own = base(row, host(bodyInst(shape.into(b(NODE)))));
    eq('UI-WEB-493 UI-WEB-494 and an element with the record in that default content is the fill of the node slot there: clean', `${OK(4)}`, sum(await exec(own, 'check')));
    const filled = base(row, host(bodyInst(grid(b(NODE), false), ' data-ds-slot="body"')));
    eq('UI-WEB-494 UI-WEB-190 once the instance fills the slot of the row, the content is its own fill and the record in it is no fill of the node slot: EMBED-NO-SLOT at the instance in it', `1 EMBED-NO-SLOT ${HOST}:2 DS-VALB default total`, sum(await exec(filled, 'check')));
    const plainFilled = base(row, host(bodyInst(grid(a(), false), ' data-ds-slot="body"')));
    eq('UI-WEB-494 and a fill of the slot of the row that holds the default nodes is clean', `${OK(5)}`, sum(await exec(plainFilled, 'check')));
  }

  // ---- UI-WEB-493, UI-WEB-473, UI-WEB-494: one name at two places, no clash with another slot of the row ------------------------------------------------
  {
    const two = (first, second) => grid(cluster(first) + cluster(second), true);
    const twoRow = rowS(two(a(NODE), a(NODE)));
    eq('UI-WEB-493 UI-WEB-473 two node slots of one sample with one name are two marks: no EMBED-NODE-SLOT, the sample is valid', OK(10), sum(await exec(base(twoRow, host(inst(two(DEFAULT_NODE, DEFAULT_NODE)))), 'check')));
    for (const [what, first, second, n] of [['the first place', b(NODE), DEFAULT_NODE, 10], ['the second place', DEFAULT_NODE, b(NODE), 10], ['both places', b(NODE), '<em data-ds-slot="total">P</em>', 9]]) {
      const root = base(twoRow, host(inst(two(first, second))));
      eq(`UI-WEB-494 the instance fills ${what} by its place and the other keeps the default: clean`, OK(n), sum(await exec(root, 'check')));
      eq(`UI-WEB-494 refresh keeps what the instance fills at ${what}, and writes nothing`, `${REF(0, n)}|${host(inst(two(first, second)))}`, `${sum(await exec(root, 'refresh'))}|${read(root, HOST)}`);
    }
    // An element that carries the name at a place that is no node slot fills nothing: the place decides, never the name alone.
    const elsewhere = base(twoRow, host(inst(grid(`<i data-ds="DS-VALB@1" class="valb" data-ds-state="default" data-ds-slot="total">B</i>${cluster(DEFAULT_NODE)}${cluster(DEFAULT_NODE)}`, true))));
    eq('UI-WEB-494 an element with the name at a place that is no node slot is no fill: the instance is drift', `1 EMBED-DRIFT ${HOST}:2 DS-ROW default`, sum(await exec(elsewhere, 'check')).split('|')[0]);
    // A name that another slot of the row holds is no clash with a node slot inside an own fill.
    const extra = '<em class="row__extra" data-ds-slot="total"></em>';
    const clash = rowS(grid(a(NODE), true) + extra);
    const filled = (n) => inst(grid(n, true) + '<em class="row__extra" data-ds-slot="total">X</em>');
    eq('UI-WEB-493 UI-WEB-473 a name that another slot of the row holds is no clash with a node slot inside an own fill: no EMBED-NODE-SLOT, the row slot is filled as before', OK(4), sum(await exec(base(clash, host(filled(DEFAULT_NODE))), 'check')));
    const both = base(clash, host(filled(b(NODE))));
    eq('UI-WEB-494 UI-WEB-176 the fill of the row slot and the fill of the node slot of one name stand side by side', `${OK(4)}|${REF(0, 4)}|${host(filled(b(NODE)))}`, `${sum(await exec(both, 'check'))}|${sum(await exec(both, 'refresh'))}|${read(both, HOST)}`);
  }

  // ---- UI-WEB-495, UI-WEB-488, UI-WEB-489, UI-WEB-204: convert ------------------------------------------------------------------------------------------
  for (const [kind, shape] of Object.entries(SHAPES)) {
    const row = rowS(shape.into(a(NODE)));
    const settled = async (root, label, wantPage) => {
      eq(`UI-WEB-495 UI-WEB-489 the instance holds the record on the element of the copy at the place (${label})`, wrote(wantPage), read(root, HOST));
      eq(`UI-WEB-495 the converted page passes check and check --release (${label})`, 'true|true', `${/^0 ui-web-embed: OK/.test(sum(await exec(root, 'check')))}|${/^0 ui-web-embed: OK/.test(sum(await exec(root, 'check', '--release')))}`);
      eq(`UI-WEB-495 UI-WEB-204 a second convert changes nothing, and refresh keeps the page (${label})`, wrote(`0 ${SUMMARY(0, 0, 0, 0)}|${wantPage}`), `${sum(await exec(root, 'convert'))}|${(await exec(root, 'refresh'), read(root, HOST))}`);
    };
    // A copy that holds a copy of another element at the place: the nested copies convert first (UI-WEB-197).
    const copyB = base(row, host(copyOf(shape.copy('<i data-ds="DS-VALB@1" class="valb">B</i>'))));
    eq(`UI-WEB-495 UI-WEB-488 UI-WEB-197 a copy of the row that holds a copy of another element at the place converts (${kind}): the nested copies first, nothing unmatched`, CONVERTED([...shape.nested, 'DS-VALB', 'DS-ROW']), sum(await exec(copyB, 'convert')));
    await settled(copyB, `${kind}, a copy of another element`, host(inst(shape.into(b(NODE)))));
    // A copy that holds plain markup there, whatever its tag: the record stands after its last attribute (UI-WEB-202).
    const copyP = base(row, host(copyOf(shape.copy('<em class="x">P</em>'))));
    eq(`UI-WEB-495 UI-WEB-488 a copy that holds a plain element at the place converts, whatever its tag (${kind})`, CONVERTED([...shape.nested, 'DS-ROW']), sum(await exec(copyP, 'convert')));
    await settled(copyP, `${kind}, a plain element`, host(inst(shape.into('<em class="x" data-ds-slot="total">P</em>'))));
    // A copy that holds the default node there, byte-equal as the nested copy has become an instance, has no fill and no record is written.
    const copyD = base(row, host(copyOf(shape.copy('<b data-ds="DS-VALA@1" class="vala">A</b>'))));
    eq(`UI-WEB-495 UI-WEB-488 a copy that holds the default node at the place converts with no fill (${kind})`, CONVERTED([...shape.nested, 'DS-VALA', 'DS-ROW']), sum(await exec(copyD, 'convert')));
    await settled(copyD, `${kind}, the default node`, host(inst(shape.into(DEFAULT_NODE))));
    // Text only, several elements and, where the parent holds the place alone, no node: the copy does not match, and the first difference names the place.
    const text = base(row, host(copyOf(shape.copy('text'))));
    const textOut = await exec(text, 'convert');
    check(`UI-WEB-488 UI-WEB-205 a copy that holds only text at the place does not match (${kind}): the place is text, and no slot mark is inferred at the parent`, unmatched(textOut).startsWith(`CONVERT-UNMATCHED ${HOST}:2 DS-ROW no state matches; default first differs at line 2: text`) && marks(textOut) === '', JSON.stringify(textOut.lines));
    const several = base(row, host(copyOf(shape.copy('<em class="x">1</em><em class="y">2</em>'))));
    const severalOut = await exec(several, 'convert');
    check(`UI-WEB-488 UI-WEB-205 a copy that holds several elements at the place does not match (${kind}): the second element is the place, and no slot mark is inferred`, unmatched(severalOut).startsWith(`CONVERT-UNMATCHED ${HOST}:2 DS-ROW no state matches; default first differs at line 2: element em`) && marks(severalOut) === '', JSON.stringify(severalOut.lines));
  }
  {
    const shape = SHAPES['a fill closed explicitly'];
    const none = base(rowS(shape.into(a(NODE))), host(copyOf(shape.copy(''))));
    const noneOut = await exec(none, 'convert');
    check('UI-WEB-488 UI-WEB-205 a copy that holds no node at the place does not match: the place is the missing element, and no slot mark is inferred at the parent', unmatched(noneOut).startsWith(`CONVERT-UNMATCHED ${HOST}:2 DS-ROW no state matches; default first differs at line 2: element b`) && marks(noneOut) === '', JSON.stringify(noneOut.lines));
    eq('UI-WEB-488 UI-WEB-198 and the sample is as it was, no node slot or slot mark written', rowS(shape.into(a(NODE))), read(none, ROWS));
  }

  // ---- UI-WEB-496: a record in an own fill that is no node slot keeps its meaning and is no mark of X -------------------------------------------------
  {
    const shape = SHAPES['a fill closed explicitly'];
    // A name that the nested element marks as a slot stays the record of that instance: the sample is valid, as it was, the content filled at the row as before.
    const vc = (text) => `<u data-ds="DS-VALC@1" class="valc" data-ds-state="default" data-ds-slot="total">${text}</u>`;
    const oldRoot = base(rowS(shape.into(vc('C'))), host(inst(shape.into(vc('fill')))));
    eq('UI-WEB-496 UI-WEB-472 UI-WEB-176 a name that the nested element marks as a slot stays the record of that instance inside an own fill: the sample is valid, the content of its slot is its own', OK(4), sum(await exec(oldRoot, 'check')));
    eq('UI-WEB-496 UI-WEB-190 and refresh changes nothing', REF(0, 4), sum(await exec(oldRoot, 'refresh')));
    // A value that is no name: no mark of the row and no EMBED-NODE-SLOT, the findings are those of the nested instance, as on master.
    const badName = base(rowS(shape.into(a(' data-ds-slot="Bad_Name"'))), host(inst(shape.into(DEFAULT_NODE))));
    const badOut = await exec(badName, 'check');
    eq('UI-WEB-496 UI-WEB-181 a value that is no name is no node slot inside an own fill: EMBED-NO-SLOT at the nested instance, as before', `1 EMBED-NO-SLOT ${ROWS}:1 DS-VALA default Bad_Name|EMBED-SOURCE-UNPARSABLE ${HOST}:2 DS-ROW default ${ROWS} an instance in the sample is EMBED-NO-SLOT`, sum(badOut));
    eq('UI-WEB-496 and no EMBED-NODE-SLOT is printed for it', '', nodeLines(badOut));
    // A root that lists data-ds-closed-slot: no node slot, no EMBED-NODE-SLOT, and no sample made unusable by a node slot.
    const closed = base(rowS(shape.into(a(`${NODE} data-ds-closed-slot="total"`))), host(inst(shape.into(DEFAULT_NODE))));
    const closedOut = await exec(closed, 'check');
    eq('UI-WEB-496 UI-WEB-472 a root inside an own fill that lists data-ds-closed-slot is no node slot and no EMBED-NODE-SLOT is printed for it', '', nodeLines(closedOut));
    eq('UI-WEB-496 UI-WEB-491 UI-WEB-181 and the record is the nested instance\'s own as it was: EMBED-NO-SLOT at it and no refusal of a node slot', `1 EMBED-NO-SLOT ${ROWS}:1 DS-VALA default total|EMBED-SOURCE-UNPARSABLE ${HOST}:2 DS-ROW default ${ROWS} an instance in the sample is EMBED-NO-SLOT`, sum(closedOut));
    // Inside an own fill the name of an earlier node slot or of a slot of the row is no clash, and outside every fill a node slot of the same name is as before.
    const outside = base(rowS(shape.into(a(NODE)) + a(NODE)), host(inst(shape.into(DEFAULT_NODE) + DEFAULT_NODE)));
    eq('UI-WEB-496 UI-WEB-490 UI-WEB-485 a node slot outside every fill of the same name is no clash with the one inside an own fill', OK(5), sum(await exec(outside, 'check')));
    const clash = base(rowS(a(NODE) + a(NODE)), host(inst(DEFAULT_NODE + DEFAULT_NODE)));
    eq('UI-WEB-496 UI-WEB-490 outside every fill a name that another node slot holds is refused as before', `1 EMBED-NODE-SLOT ${ROWS}:1 total name already a slot of the element|EMBED-SOURCE-UNPARSABLE ${HOST}:2 DS-ROW default ${ROWS} node slot refused: name already a slot of the element`, sum(await exec(clash, 'check')));
  }

  // ---- UI-WEB-497, UI-WEB-492, UI-WEB-390: the neutral form ---------------------------------------------------------------------------------------------
  for (const [kind, shape] of Object.entries(ALL_SHAPES)) {
    const two = { default: rowS(shape.into(a(NODE), true)), wide: rowS(shape.into(a(` data-ds-text="atext"${NODE}`, 'Wide'), true)) };
    eq(`UI-WEB-497 UI-WEB-390 two states that differ only inside the node of a node slot in an own fill are EMBED-STATE-INDISTINCT (${kind})`, `1 EMBED-STATE-INDISTINCT ${SAMPLE('row', 'wide')}:1 DS-ROW default wide`, sum(await exec(base(two, host(inst(shape.into(DEFAULT_NODE)))), 'check')));
    const changed = { default: rowS(shape.into(a(NODE), true)), wide: rowS(shape.into(a(NODE), true)).replace('class="row"', 'class="row row-wide"') };
    eq(`UI-WEB-497 a change of a state at a place no instance owns clears it (${kind})`, OK(shape.n2), sum(await exec(base(changed, host(inst(shape.into(DEFAULT_NODE)))), 'check')));
    const around = { default: rowS(shape.into(a(NODE), true)), wide: rowS(shape.into(`<span class="around">w</span>${a(NODE)}`, true)) };
    eq(`UI-WEB-497 UI-WEB-476 a difference in the own fill outside the node keeps two states distinct (${kind})`, 'true', String(!sum(await exec(base(around, host(inst(shape.into(DEFAULT_NODE)))), 'check')).includes('EMBED-STATE-INDISTINCT')));
  }

  // ---- UI-WEB-498: what was valid keeps its findings, and a copy that converted keeps its bytes -------------------------------------------------------
  {
    const shape = SHAPES['a fill closed implicitly'];
    // A sample that marks no node slot inside its own fill is read as before: the nested instance there is an instance of its own element.
    const plainRow = rowS(shape.into(a()));
    const plain = base(plainRow, host(inst(shape.into(DEFAULT_NODE))));
    eq('UI-WEB-498 UI-WEB-472 a sample with no record on the nested root inside its own fill is valid and clean, as before', `${OK(shape.n)}|${REF(0, shape.n)}`, `${sum(await exec(plain, 'check'))}|${sum(await exec(plain, 'refresh'))}`);
    eq('UI-WEB-498 the stale nested instance of a sample with no node slot is the drift it was', `1 EMBED-DRIFT ${ROWS}:1 DS-VALA default`, sum(await exec(base(rowS(shape.into(a('', 'OLD'))), host(inst(shape.into(DEFAULT_NODE)))), 'check')));
    // A copy converts to the same bytes before the node slot is marked, with the CONVERT-COPY line it had.
    const copy = base(plainRow, host(copyOf(shape.copy('<b data-ds="DS-VALA@1" class="vala">A</b>'))));
    eq('UI-WEB-498 UI-WEB-207 a copy of the row converts before the node slot is marked, with the CONVERT-COPY lines it had', CONVERTED([...shape.nested, 'DS-VALA', 'DS-ROW']), sum(await exec(copy, 'convert')));
    eq('UI-WEB-498 and the instance holds the bytes it had', host(inst(shape.into(DEFAULT_NODE))), read(copy, HOST));
    // The same copy converts to the same bytes with the same lines after the sample marks the node slot: the default node needs no record.
    const marked = base(rowS(shape.into(a(NODE))), host(copyOf(shape.copy('<b data-ds="DS-VALA@1" class="vala">A</b>'))));
    eq('UI-WEB-498 UI-WEB-493 the same copy converts to the same lines once the node slot is marked', CONVERTED([...shape.nested, 'DS-VALA', 'DS-ROW']), sum(await exec(marked, 'convert')));
    eq('UI-WEB-498 UI-WEB-493 and to the same bytes', host(inst(shape.into(DEFAULT_NODE))), read(marked, HOST));
    // A copy with another element at the place of a node slot that the sample does not mark is a difference as it was: a slot mark is inferred or the copy is unmatched.
    const other = base(plainRow, host(copyOf(shape.copy('<i data-ds="DS-VALB@1" class="valb">B</i>'))));
    const otherOut = await exec(other, 'convert');
    check('UI-WEB-498 UI-WEB-493 a copy with another element at the place of a node slot that the sample does not mark differs there as it did: the sample gets a slot mark', marks(otherOut) === `CONVERT-MARK ${ROWS}:1 DS-ROW default slot slot-1`, JSON.stringify(otherOut.lines));
    // A difference elsewhere in the own fill is inferred as before, with or without a node slot in it.
    const sib = (y) => rowS(grid(`<em class="s">k</em>${y}`, true));
    const siblingCopy = (y) => host(copyOf(gridCopy(`<em class="s">z</em>${y}`)));
    const withMark = await exec(base(sib(a(NODE)), siblingCopy('<b data-ds="DS-VALA@1" class="vala">A</b>')), 'convert');
    const withoutMark = await exec(base(sib(a()), siblingCopy('<b data-ds="DS-VALA@1" class="vala">A</b>')), 'convert');
    eq('UI-WEB-498 UI-WEB-475 a difference in the own fill outside the node is judged as before: the same lines with the node slot marked as without it', sum(withoutMark), sum(withMark));
  }

  // ---- UI-DSG-113, UI-DSG-114: the text the layer gives the Designer ----------------------------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const section = style.slice(style.indexOf('<!-- id: embedded -->'));
    check('UI-DSG-113 UI-WEB-493 the text says that a node slot may also stand on the root of a nested instance inside an own fill of the element, so a place a caller projects into may sit inside the fill of another nested instance', /A node slot may also stand inside an own fill of the element[^:]*: write `data-ds-slot="<name>"` on the root of a nested instance that lies inside the fill of a slot that is no mark of the element, at any depth, so the place a caller projects into may sit inside the fill of another nested instance/.test(section));
    check('UI-DSG-113 UI-WEB-493 it says that the slot is told apart by its node, so one name may stand at several places and is no clash with another slot of the element', /told apart by its node and never by its name, so one name may stand at several such places and is no clash with another slot of the element/.test(section));
    check('UI-DSG-113 UI-WEB-494 it says that an instance fills it at its place with one element that carries the name', /an instance fills it at its place with one element that carries the name, as outside a fill/.test(section));
    check('UI-DSG-113 UI-WEB-495 UI-WEB-497 it says that convert matches a copy with one other element there and writes the attribute, and that two states that differ only inside the default node are EMBED-STATE-INDISTINCT', /`convert` matches a copy with one other element there and writes the attribute on it, and two states that differ only inside the default node there are `EMBED-STATE-INDISTINCT`, as outside a fill/.test(section));
    check('UI-DSG-114 UI-WEB-496 the text says that inside an own fill a record on a nested root whose name the nested element marks stays the record of that instance, and that a value that is no slot name or a root with data-ds-closed-slot is no mark of the element and the findings it gave before stand', /Inside an own fill a `data-ds-slot` record on a nested root whose name the nested element marks as a slot stays the record of that instance, and a value that is no slot name or a root that also carries `data-ds-closed-slot` is no mark of the element and the findings it gave before stand \(`EMBED-NO-SLOT` at the nested instance, `EMBED-SOURCE-UNPARSABLE` at an instance that reaches the sample\)/.test(section));
    check('UI-DSG-114 UI-WEB-496 it says that EMBED-NODE-SLOT is never printed for a root inside an own fill, and that the refusals keep their meaning outside every fill', /`EMBED-NODE-SLOT` is never printed for a root inside an own fill and makes no instance or copy unusable, while outside every fill the refusals above keep their meaning/.test(section));
    check('UI-DSG-114 UI-WEB-498 it says that a sample that marks no such node slot is read as before and an instance that writes no element there has the default node and is no drift', /A sample that marks no node slot inside an own fill is read exactly as before, and an instance that writes no element at such a place has the default node and is no drift/.test(section));
  }

  finish('ui-web-embed node slot inside an own fill (data-ds-slot on the root of a nested instance inside the fill of a slot that is no mark of the element: the node is told by its place, an instance fills it with one element at that place, refresh keeps it, check accepts it, convert matches a copy there and writes the record, a record that is no node slot gives no finding, the neutral form empties the node, and the text the layer gives the Designer)');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
