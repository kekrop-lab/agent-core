// tests/lib/ui-web-embed-node-slot-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the node slot of a nested instance (Task #1353; facts
// UI-WEB-485 to UI-WEB-492, UI-DSG-110 to UI-DSG-112, and the facts they edit, named in the label of each case: UI-WEB-175, UI-WEB-176, UI-WEB-181,
// UI-WEB-190, UI-WEB-193, UI-WEB-330, UI-WEB-331, UI-WEB-418, UI-DSG-62): `data-ds-slot="<name>"` on the root of an instance nested in the sample of an
// element, where the nested element marks no slot of that name, makes the whole nested node the default content of a slot that an instance of the
// element fills with one element of its own, no wrapper around it (an instance of another element, an unmarked copy or plain markup). The cases are the
// form and its default node, the fill and what `refresh` and `check` do with it, `convert` matching a copy at the place and the record it writes, the
// refusals `EMBED-NODE-SLOT` and their cascade, the fill whose element marks the same name, the neutral form of two states, the meanings that stay as
// they were, and the text the layer gives the Designer. The fixture is a project of neutral elements (a value A, a value B, a value C that marks a slot of
// its root, a row that embeds the value A, a page); no Storybook, no browser. The command runs in process. Node core only.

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
const SCREEN_DIR = 'src/features/main/screens/home';
const SCREEN = `${SCREEN_DIR}/design/samples/default.html`;

function passport(id, dir, states, baseState) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], ...(baseState ? { base: baseState } : {}), states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}

// The value elements. A text mark on the root of each, so an instance of it may carry an override; the value C marks a slot on its root.
const VALA = '<b data-ds="DS-VALA@1" class="vala" data-ds-text="atext">A</b>\n';
const VALB = '<i data-ds="DS-VALB@1" class="valb" data-ds-text="label">B</i>\n';
const VALC = '<u data-ds="DS-VALC@1" class="valc" data-ds-slot="total">C</u>\n';
// The instance of the value A as the expansion writes it: `rec` is the record of a node slot that the sample of the row keeps on it.
const a = (rec = '', text = 'A') => `<b data-ds="DS-VALA@1" class="vala" data-ds-state="default"${rec}>${text}</b>`;
const NODE = ' data-ds-slot="total"';
// The row: a text mark and the total, a nested instance of the value A that stands where the row places its caller's element.
const row = (n = a(NODE), extra = '') => `<div data-ds="DS-ROW@1" class="row"><span class="row__name" data-ds-text="name">Name</span>${n}${extra}</div>\n`;
const ROW = row();
// An instance of the row as `refresh` writes it, with the element at the place of the nested node (the default node, or the fill).
const inst = (n, name = 'Name', extra = '') => `<div data-ds="DS-ROW@1" class="row" data-ds-state="default"><span class="row__name">${name}</span>${n}${extra}</div>`;
const DEFAULT_NODE = a();
const b = (attrs = '', text = 'B') => `<i data-ds="DS-VALB@1" class="valb" data-ds-state="default"${attrs}>${text}</i>`;
const page = (...lines) => `<main data-ds="DS-PAGE@1" class="page">\n${lines.map((l) => `  ${l}`).join('\n')}\n</main>\n`;
const copyOf = (n, name = 'Name') => `<div data-ds="DS-ROW@1" class="row"><span class="row__name">${name}</span>${n}</div>`;

// `elements` is [dir, id, {state: sample text}]; `files` replaces or adds files by repo-relative path (null removes one).
function project(elements, files = {}) {
  const root = tmp('ui-web-embed-node-slot');
  for (const [dir, id, states, baseState] of elements) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), Object.keys(states), baseState));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    for (const [name, text] of Object.entries(states)) put(root, SAMPLE(dir, name), text);
  }
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(files)) {
    if (content === null) fs.rmSync(path.join(root, ...rel.split('/')), { force: true });
    else put(root, rel, content);
  }
  return root;
}
// The usual fixture: the values A, B and C, the row with `rowSample` and a page with `pageSample`; `more` adds elements.
const base = (rowSample, pageSample, more = [], files = {}) => project([
  ['vala', 'DS-VALA', { default: VALA }], ['valb', 'DS-VALB', { default: VALB }], ['valc', 'DS-VALC', { default: VALC }],
  ['row', 'DS-ROW', typeof rowSample === 'string' ? { default: rowSample } : rowSample], ['page', 'DS-PAGE', { default: pageSample }], ...more,
], files);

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
const OK = (n, u = 0) => `ui-web-embed: OK (${n} checked, ${u} unmarked)`;
const REF = (r, u) => `ui-web-embed: OK (${r} refreshed, ${u} unchanged)`;
const SUMMARY = (e, c, u, am) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${am} ambiguous`;
const CLASH = 'name already a slot of the element';
const CLOSED_ON = 'closed slot on a node slot';
const NSL = (rel, line, name, why) => `EMBED-NODE-SLOT ${rel}:${line} ${name} ${why}`;

(async () => {
  // ---- UI-WEB-485, UI-WEB-487: the form, the default node, the expansion ---------------------------------------------------------------------
  {
    const root = base(ROW, page(inst(DEFAULT_NODE)));
    eq('UI-WEB-485 UI-WEB-175 a data-ds-slot on the root of a nested instance whose element marks no slot of that name is a node slot: the sample is valid, an instance with the default node is clean', `0 ${OK(2)}`, sum(await exec(root, 'check')));
    eq('UI-WEB-487 UI-WEB-180 the default node is written by its own element, without the record of the slot: refresh changes nothing', `0 ${REF(0, 2)}`, sum(await exec(root, 'refresh')));
    eq('UI-WEB-487 the page is untouched', page(inst(DEFAULT_NODE)), read(root, PAGE));
    const stale = base(ROW, page(inst(a('', 'OLD'))));
    eq('UI-WEB-487 UI-WEB-161 an instance whose default node differs from the expansion is drift', `1 EMBED-DRIFT ${PAGE}:2 DS-ROW default`, sum(await exec(stale, 'check')));
    eq('UI-WEB-487 refresh writes the default node over it, no record of the slot on it', `0 ${REF(1, 1)}`, sum(await exec(stale, 'refresh')));
    eq('UI-WEB-487 the page holds the default node', page(inst(DEFAULT_NODE)), read(stale, PAGE));
    // The nested instance in the sample of the row is itself judged against its own element, the record kept where the expansion writes it.
    const old = base(row(a(NODE, 'OLD')), page(inst(DEFAULT_NODE)));
    eq('UI-WEB-485 UI-WEB-180 UI-WEB-161 the nested instance in the sample drifts as any nested instance does', `1 EMBED-DRIFT ${ROWS}:1 DS-VALA default`, sum(await exec(old, 'check')));
    eq('UI-WEB-485 refresh rewrites it and keeps the record of the slot', `0 ${REF(1, 1)}`, sum(await exec(old, 'refresh')));
    eq('UI-WEB-485 UI-WEB-178 the record stands after the state, where the expansion writes it', row(a(NODE)), read(old, ROWS));
    eq('UI-WEB-485 a second refresh changes nothing', `0 ${REF(0, 2)}`, sum(await exec(old, 'refresh')));
  }

  // ---- UI-WEB-485: what keeps its meaning ----------------------------------------------------------------------------------------------------
  {
    // A name that the nested element marks as a slot is the record of that nested instance, as before: valid on master, the same findings.
    const oldRow = row('<u data-ds="DS-VALC@1" class="valc" data-ds-state="default" data-ds-slot="total">C</u>');
    const oldInst = inst('<u data-ds="DS-VALC@1" class="valc" data-ds-state="default" data-ds-slot="total">fill</u>');
    const root = base(oldRow, page(oldInst));
    eq('UI-WEB-485 UI-WEB-176 UI-WEB-330 a name that the nested element marks as a slot stays the record of that instance: the sample is valid, as it was', `0 ${OK(2)}`, sum(await exec(root, 'check')));
    eq('UI-WEB-485 UI-WEB-331 the content of the slot is filled at the row as before: refresh changes nothing', `0 ${REF(0, 2)}`, sum(await exec(root, 'refresh')));
    const drift = base(oldRow, page(inst('<u data-ds="DS-VALC@1" class="valc" data-ds-state="default">C</u>')));
    eq('UI-WEB-485 and the instance that lost the record is drift as it was', `1 EMBED-DRIFT ${PAGE}:2 DS-ROW default`, sum(await exec(drift, 'check')));
    // The sample of the nested element is read in every state the nested instance names (UI-WEB-485): a state that marks the name makes it the record of
    // that instance, a state that does not leaves it a node slot.
    const vald = { default: '<u data-ds="DS-VALD@1" class="vald">D</u>\n', slotted: '<u data-ds="DS-VALD@1" class="vald vald-slotted" data-ds-slot="total">D</u>\n' };
    const dRow = (state, rec) => row(`<u data-ds="DS-VALD@1" class="vald" data-ds-state="${state}"${rec}>D</u>`);
    const dPage = (state, rec = '') => page(inst(`<u data-ds="DS-VALD@1" class="vald" data-ds-state="${state}"${rec}>D</u>`));
    const states = (rowSample, pageSample) => base(rowSample, pageSample, [['vald', 'DS-VALD', vald]]);
    eq('UI-WEB-485 a state the nested instance names that does not mark the name leaves it a node slot', `0 ${OK(2)}`, sum(await exec(states(dRow('default', NODE), dPage('default')), 'check')));
    const named = states(dRow('slotted', NODE).replace('class="vald"', 'class="vald vald-slotted"'), dPage('slotted', NODE).replace('class="vald"', 'class="vald vald-slotted"'));
    eq('UI-WEB-485 UI-WEB-176 a state the nested instance names that marks the name makes it the record of that instance, as before', `0 ${OK(2)}`, sum(await exec(named, 'check')));
    // A value that is no name stays EMBED-NO-SLOT at the nested instance.
    const bad = base(row(a(' data-ds-slot="Bad_Name"')), page(inst(DEFAULT_NODE)));
    eq('UI-WEB-485 UI-WEB-181 a value that is no name is no node slot: EMBED-NO-SLOT at the nested instance', `1 EMBED-NO-SLOT ${ROWS}:1 DS-VALA default Bad_Name|EMBED-SOURCE-UNPARSABLE ${PAGE}:2 DS-ROW default ${ROWS} an instance in the sample is EMBED-NO-SLOT`, sum(await exec(bad, 'check')));
    // A sample of a screen reads the record as before: the instance there fills no slot of an element.
    const screen = base(ROW, page(inst(DEFAULT_NODE)), [], {
      [`${SCREEN_DIR}/design/home.json`]: { level: 'screen', route: '/', layout: 'main', builtFrom: ['DS-PAGE'], states: [{ name: 'default', sample: SCREEN }] },
      [SCREEN]: `<div class="screen">${a(NODE)}</div>\n`,
      'src/app/layouts/main/design/main.json': { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: 'src/app/layouts/main/design/samples/default.html' }] },
      'src/app/layouts/main/design/samples/default.html': '<div class="layout"><i>x</i></div>\n',
    });
    eq('UI-WEB-485 UI-WEB-330 in the sample of a screen the record is read as before: EMBED-NO-SLOT at the instance', `1 EMBED-NO-SLOT ${SCREEN}:1 DS-VALA default total`, sum(await exec(screen, 'check')));
  }

  // ---- UI-WEB-486, UI-WEB-487: the fill ------------------------------------------------------------------------------------------------------
  {
    const fill = inst(b(NODE));
    const root = base(ROW, page(fill));
    eq('UI-WEB-486 UI-WEB-190 an instance of another element at the place with the record is the fill: check is clean, the instance in it judged on its own', `0 ${OK(3)}`, sum(await exec(root, 'check')));
    eq('UI-WEB-486 UI-WEB-487 refresh keeps the fill as written', `0 ${REF(0, 3)}`, sum(await exec(root, 'refresh')));
    eq('UI-WEB-486 the page is untouched', page(fill), read(root, PAGE));
    // Plain markup is a fill as well, with no wrapper around it; the instances in it are judged on their own and the markup around them is kept.
    const plain = inst('<em class="x" data-ds-slot="total">P</em>');
    const rp = base(ROW, page(plain));
    eq('UI-WEB-486 plain markup with the record is a fill: check is clean', `0 ${OK(2)}`, sum(await exec(rp, 'check')));
    const wrap = inst(`<em class="x" data-ds-slot="total">${b('', 'STALE')}</em>`);
    const rw = base(ROW, page(wrap));
    eq('UI-WEB-486 UI-WEB-190 an instance inside a plain fill is judged on its own: it is the drift, not the row', `1 EMBED-DRIFT ${PAGE}:2 DS-VALB default`, sum(await exec(rw, 'check')));
    eq('UI-WEB-486 refresh rewrites the instance in the fill', `0 ${REF(1, 2)}`, sum(await exec(rw, 'refresh')));
    eq('UI-WEB-486 UI-WEB-190 and keeps the markup of the fill around it as written', page(inst(`<em class="x" data-ds-slot="total">${b('')}</em>`)), read(rw, PAGE));
    // An unmarked copy is a fill too: check counts it as unmarked, refresh reports it as it does a copy in any fill and leaves the page as it is.
    const copy = inst('<i data-ds="DS-VALB@1" class="valb" data-ds-slot="total">B</i>');
    const rc = base(ROW, page(copy));
    eq('UI-WEB-486 UI-WEB-193 an unmarked copy with the record is a fill: check counts it as unmarked, and finds no drift at the record', `0 ${OK(2, 1)}`, sum(await exec(rc, 'check')));
    eq('UI-WEB-486 refresh reports the copy as it does a copy in any fill (EMBED-NO-STATE) and writes nothing', `1 EMBED-NO-STATE ${PAGE}:2 DS-VALB`, sum(await exec(rc, 'refresh')));
    eq('UI-WEB-486 the page is untouched by it', page(copy), read(rc, PAGE));
    // The record is the instance's own record at the place of UI-WEB-178 and the element is judged as if it were not there.
    const early = inst('<i data-ds="DS-VALB@1" class="valb" data-ds-state="default" data-ds-slot="total" data-ds-text="label">Z</i>');
    const re = base(ROW, page(early));
    eq('UI-WEB-486 UI-WEB-178 a fill that is an instance with a record of its own: the record of the slot stands after the text entries, so the other order is drift of that instance', `1 EMBED-DRIFT ${PAGE}:2 DS-VALB default`, sum(await exec(re, 'check')));
    eq('UI-WEB-486 refresh writes the record at the place among its records', `0 ${REF(1, 2)}`, sum(await exec(re, 'refresh')));
    eq('UI-WEB-486 the instance holds the overridden text and the record in the order of UI-WEB-178', page(inst('<i data-ds="DS-VALB@1" class="valb" data-ds-state="default" data-ds-text="label" data-ds-slot="total">Z</i>')), read(re, PAGE));
    // The parent of the instance in the fill is the row, as for any instance in a fill (UI-WEB-179).
    const own = base(ROW, page(inst('<i data-ds="DS-VALB@1" class="valb row__name" data-ds-state="default" data-ds-class="row__name" data-ds-slot="total">B</i>')));
    eq('UI-WEB-486 UI-WEB-179 a class that the row owns is a parent class of the instance in the fill', `0 ${OK(3)}`, sum(await exec(own, 'check')));
    const foreign = base(ROW, page(inst('<i data-ds="DS-VALB@1" class="valb nothere" data-ds-state="default" data-ds-class="nothere" data-ds-slot="total">B</i>')));
    eq('UI-WEB-486 UI-WEB-179 a class that the row does not own is EMBED-FOREIGN-CLASS at the instance in the fill', `1 EMBED-FOREIGN-CLASS ${PAGE}:2 DS-VALB default nothere`, sum(await exec(foreign, 'check')));
  }

  // ---- UI-WEB-487: what is no fill ---------------------------------------------------------------------------------------------------------
  {
    const lost = base(ROW, page(inst(b(''))));
    eq('UI-WEB-487 UI-WEB-339 an instance whose element at the place lost the record fills nothing: it is drift', `1 EMBED-DRIFT ${PAGE}:2 DS-ROW default`, sum(await exec(lost, 'check')));
    eq('UI-WEB-487 refresh writes the default node over the element', `0 ${REF(1, 1)}`, sum(await exec(lost, 'refresh')));
    eq('UI-WEB-487 the page holds the default node', page(inst(DEFAULT_NODE)), read(lost, PAGE));
    const drifted = base(ROW, page(inst(b(NODE), 'Nam')));
    eq('UI-WEB-487 UI-WEB-161 an instance that differs from the expansion outside the fill is drift', `1 EMBED-DRIFT ${PAGE}:2 DS-ROW default`, sum(await exec(drifted, 'check')));
    eq('UI-WEB-487 refresh writes the expansion over it, the fill kept as written', `0 ${REF(1, 2)}`, sum(await exec(drifted, 'refresh')));
    eq('UI-WEB-487 the page holds the expansion with the fill', page(inst(b(NODE))), read(drifted, PAGE));
    const twice = base(ROW, page(inst(b(NODE), 'Name', '<em data-ds-slot="total">again</em>')));
    eq('UI-WEB-487 UI-WEB-189 a node slot named twice in an instance is EMBED-NO-SLOT, the instance untouched', `1 EMBED-NO-SLOT ${PAGE}:2 DS-ROW default total`, sum(await exec(twice, 'check')));
    eq('UI-WEB-487 refresh leaves it as it is', `1 EMBED-NO-SLOT ${PAGE}:2 DS-ROW default total`, sum(await exec(twice, 'refresh')));
    eq('UI-WEB-487 the page is untouched', page(inst(b(NODE), 'Name', '<em data-ds-slot="total">again</em>')), read(twice, PAGE));
    // A record of the instance at the nested node under another name, or an entry at the default node, names no place of the row (UI-WEB-181).
    const other = base(ROW, page(inst(a(' data-ds-slot="other"'))));
    eq('UI-WEB-487 UI-WEB-181 a slot named at the place of the node under another name is EMBED-NO-SLOT', `1 EMBED-NO-SLOT ${PAGE}:2 DS-ROW default other`, sum(await exec(other, 'check')));
    const entry = base(ROW, page(inst('<b data-ds="DS-VALA@1" class="vala" data-ds-state="default" data-ds-text="atext">Z</b>')));
    eq('UI-WEB-487 UI-WEB-181 UI-WEB-190 an entry named for a record inside the default node is EMBED-NO-TARGET: the node is no place of the row', `1 EMBED-NO-TARGET ${PAGE}:2 DS-ROW default atext`, sum(await exec(entry, 'check')));
    // The records that the sample keeps on the nested instance are the default node's own and no finding.
    const kept = base(row(a(` data-ds-text="atext"${NODE}`, 'Z')), page(inst(a(' data-ds-text="atext"', 'Z'))));
    eq('UI-WEB-487 UI-WEB-190 a record that the sample holds on the nested node stands in the default node and is no finding', `0 ${OK(2)}`, sum(await exec(kept, 'check')));
  }

  // ---- UI-WEB-485: a nested instance of several states, a nested element with a node slot of its own, a void fill ---------------------------------
  {
    // The element E has a base state and two more; `mark` names the state whose sample marks the slot `total` on its root. The row also holds a slot element
    // of the name `total` in its own markup, so a nested root that is a node slot is refused (EMBED-NODE-SLOT) and one that is the record of the nested
    // instance is not: the line tells which meaning the record has.
    const elem = (mark) => ({
      default: `<u data-ds="DS-VALE@1" class="vale"${mark === 'default' ? ' data-ds-slot="total"' : ''}>E</u>\n`,
      wide: `<u data-ds="DS-VALE@1" class="vale vale-wide"${mark === 'wide' ? ' data-ds-slot="total"' : ''}>E</u>\n`,
      tight: `<u data-ds="DS-VALE@1" class="vale vale-tight"${mark === 'tight' ? ' data-ds-slot="total"' : ''}>E</u>\n`,
    });
    const probe = async (mark, names) => {
      const sample = row(`<u data-ds="DS-VALE@1" class="vale" data-ds-state="${names}" data-ds-slot="total">E</u>`).replace('<span class="row__name" data-ds-text="name">', '<span class="row__name" data-ds-slot="total">');
      const root = base(sample, page('<p class="none">x</p>'), [['vale', 'DS-VALE', elem(mark), 'default']]);
      return (await exec(root, 'check')).lines.filter((l) => l.startsWith('EMBED-NODE-SLOT '));
    };
    const CL = [NSL(ROWS, 1, 'total', CLASH)];
    eq('UI-WEB-485 UI-WEB-220 a nested instance of several states that none of them marks the name for is a node slot', CL.join('|'), (await probe('none', 'wide tight')).join('|'));
    eq('UI-WEB-485 a state named after the base that marks the name makes it the record of that nested instance', '', (await probe('tight', 'wide tight')).join('|'));
    eq('UI-WEB-485 the first of the states that marks it does the same', '', (await probe('wide', 'wide tight')).join('|'));
    eq('UI-WEB-485 UI-WEB-220 the base state is read with several states named after it', '', (await probe('default', 'wide tight')).join('|'));
    eq('UI-WEB-485 UI-WEB-220 the one state named with the base contributes alone, the base no change: a name only the base marks is a node slot', CL.join('|'), (await probe('default', 'default wide')).join('|'));
    eq('UI-WEB-485 and a name that the one named state marks is the record of the nested instance', '', (await probe('wide', 'default wide')).join('|'));
    eq('UI-WEB-485 UI-WEB-181 a state named twice makes the nested instance no instance to read: the record keeps its old meaning', '', (await probe('none', 'wide wide')).join('|'));
    eq('UI-WEB-485 an element with no base that is named with several states is no source to read: no node slot', '', (await (async () => { const r = base(row('<u data-ds="DS-VALE@1" class="vale" data-ds-state="wide tight" data-ds-slot="total">E</u>').replace('<span class="row__name" data-ds-text="name">', '<span class="row__name" data-ds-slot="total">'), page('<p class="none">x</p>'), [['vale', 'DS-VALE', { wide: elem('none').wide, tight: elem('none').tight }]]); return (await exec(r, 'check')).lines.filter((l) => l.startsWith('EMBED-NODE-SLOT ')); })()).join('|'));
    eq('UI-WEB-485 UI-WEB-181 an undeclared state does the same', '', (await probe('none', 'huge')).join('|'));
    // A combination as the nested root works through check and refresh, with the default node and with a fill.
    const comp = `<u data-ds="DS-VALE@1" class="vale vale-wide vale-tight" data-ds-state="wide tight"${NODE}>E</u>`;
    const compDefault = comp.replace(NODE, '');
    const states = [['vale', 'DS-VALE', elem('none'), 'default']];
    const cr = base(row(comp), page(inst(compDefault)), states);
    eq('UI-WEB-485 UI-WEB-487 a node slot whose nested root names two states: the sample is valid, an instance with the default node is clean', `0 ${OK(2)}`, sum(await exec(cr, 'check')));
    const cs = base(row(comp), page(inst(b(NODE))), states);
    eq('UI-WEB-486 and an instance with a fill is clean, the fill kept by refresh', `0 ${OK(3)}|0 ${REF(0, 3)}`, `${sum(await exec(cs, 'check'))}|${sum(await exec(cs, 'refresh'))}`);
    const stale = base(row(comp), page(inst(compDefault.replace('>E<', '>OLD<'))), states);
    eq('UI-WEB-487 refresh writes the composed default node, without the record', `0 ${REF(1, 1)}`, sum(await exec(stale, 'refresh')));
    eq('UI-WEB-487 the page holds it', page(inst(compDefault)), read(stale, PAGE));

    // A nested element that holds a node slot of the name itself marks that name: the record on the nested root keeps its old meaning (UI-WEB-485).
    const IN = `<div data-ds="DS-IN@1" class="in">${a(NODE)}</div>\n`;
    const inOf = (rec, n = DEFAULT_NODE) => `<div data-ds="DS-IN@1" class="in" data-ds-state="default"${rec}>${n}</div>`;
    const more = [['in', 'DS-IN', { default: IN }]];
    const ownSlotRow = row(inOf(NODE)).replace('<span class="row__name" data-ds-text="name">', '<span class="row__name" data-ds-slot="total">');
    eq('UI-WEB-485 and it is no node slot to refuse either: no EMBED-NODE-SLOT line is printed for it', '', (await exec(base(ownSlotRow, page(inst(inOf(''))), more), 'check')).lines.filter((l) => l.startsWith('EMBED-NODE-SLOT ')).join('|'));
    const own = base(row(inOf(NODE)), page(inst(inOf(''))), more);
    eq('UI-WEB-485 UI-WEB-181 a name that the nested element holds as a node slot is no node slot of the row: EMBED-NO-SLOT at the nested instance', `1 EMBED-NO-SLOT ${ROWS}:1 DS-IN default total|EMBED-SOURCE-UNPARSABLE ${PAGE}:2 DS-ROW default ${ROWS} an instance in the sample is EMBED-NO-SLOT`, sum(await exec(own, 'check')));
    const fillIn = base(ROW, page(inst(inOf(NODE))), more);
    eq('UI-WEB-491 UI-WEB-181 a fill that is an instance of an element that holds a node slot of the name is EMBED-NO-SLOT at the instance of the row', `1 EMBED-NO-SLOT ${PAGE}:2 DS-ROW default total`, sum(await exec(fillIn, 'check')));

    // A fill that is a void element, written with or without the slash, is one element at the place.
    for (const img of ['<img class="x" data-ds-slot="total">', '<img class="x" data-ds-slot="total"/>']) {
      const rv = base(ROW, page(inst(img)));
      eq(`UI-WEB-486 a void element with the record is a fill: ${img}`, `0 ${OK(2)}|0 ${REF(0, 2)}`, `${sum(await exec(rv, 'check'))}|${sum(await exec(rv, 'refresh'))}`);
      eq('UI-WEB-487 and the page is as written', page(inst(img)), read(rv, PAGE));
    }
    const vc = base(ROW, page(copyOf('<img class="x">')));
    const vcOut = await exec(vc, 'convert');
    eq('UI-WEB-488 UI-WEB-489 a copy that holds a void element at the place converts, the record after its last attribute', `0 CONVERT-COPY ${PAGE}:2 DS-ROW default|${SUMMARY(0, 1, 0, 0)}`, sum(vcOut));
    eq('UI-WEB-489 the page holds the record on it', wrote(page(inst('<img class="x" data-ds-slot="total">'))), read(vc, PAGE));
  }

  // ---- UI-WEB-487: a record deeper in the default node ------------------------------------------------------------------------------------
  {
    const valf = '<div data-ds="DS-VALF@1" class="valf"><span class="valf__t">f</span></div>\n';
    const f = (inner = '<span class="valf__t">f</span>', rec = '') => `<div data-ds="DS-VALF@1" class="valf" data-ds-state="default"${rec}>${inner}</div>`;
    const more = [['valf', 'DS-VALF', { default: valf }]];
    const fRow = row(f('<span class="valf__t">f</span>', NODE));
    const clean = base(fRow, page(inst(f())), more);
    eq('UI-WEB-487 a default node with markup inside is clean', `0 ${OK(2)}`, sum(await exec(clean, 'check')));
    const stray = base(fRow, page(inst(f('<span class="valf__t" data-ds-slot="x">f</span>'))), more);
    eq('UI-WEB-487 UI-WEB-181 a slot named for a node inside the default node is EMBED-NO-SLOT at the instance of the row', `1 EMBED-NO-SLOT ${PAGE}:2 DS-ROW default x`, sum(await exec(stray, 'check')));
    const owned = base(fRow, page(inst(f('<span class="valf__t" data-ds-text="t">g</span>'))), more);
    eq('UI-WEB-487 UI-WEB-181 an entry named for a node inside the default node is EMBED-NO-TARGET at the instance of the row', `1 EMBED-NO-TARGET ${PAGE}:2 DS-ROW default t`, sum(await exec(owned, 'check')));
  }

  // ---- UI-WEB-490, UI-WEB-491: the refusals -----------------------------------------------------------------------------------------------
  {
    const ownSlot = row().replace('<span class="row__name" data-ds-text="name">', '<span class="row__name" data-ds-slot="total">');
    const r1 = base(ownSlot, page(inst(DEFAULT_NODE)));
    eq('UI-WEB-490 a node slot whose name a slot element of the own markup holds is EMBED-NODE-SLOT, with the instance that reaches the sample unusable', `1 ${NSL(ROWS, 1, 'total', CLASH)}|EMBED-SOURCE-UNPARSABLE ${PAGE}:2 DS-ROW default ${ROWS} node slot refused: ${CLASH}`, sum(await exec(r1, 'check')));
    const dup = row(a(NODE) + a(NODE));
    const r2 = base(dup, page(inst(DEFAULT_NODE)));
    eq('UI-WEB-490 a second node slot of one name is refused, one line for the refused root', `1 ${NSL(ROWS, 1, 'total', CLASH)}|EMBED-SOURCE-UNPARSABLE ${PAGE}:2 DS-ROW default ${ROWS} node slot refused: ${CLASH}`, sum(await exec(r2, 'check')));
    // Another nested root passes a record of the name through (UI-WEB-335): the name is held already.
    const held = row(a(NODE) + '<u data-ds="DS-VALC@1" class="valc" data-ds-state="default" data-ds-slot="total">C</u>');
    const r3 = base(held, page(inst(DEFAULT_NODE)));
    eq('UI-WEB-490 UI-WEB-335 a node that passes a record of the name through holds it already: the node slot is refused', `1 ${NSL(ROWS, 1, 'total', CLASH)}|EMBED-SOURCE-UNPARSABLE ${PAGE}:2 DS-ROW default ${ROWS} node slot refused: ${CLASH}`, sum(await exec(r3, 'check')));
    const closedRoot = row(a(`${NODE} data-ds-closed-slot="total"`));
    const r4 = base(closedRoot, page(inst(DEFAULT_NODE)));
    const out4 = await exec(r4, 'check');
    check('UI-WEB-490 UI-WEB-397 a node slot whose root also carries data-ds-closed-slot is refused with the second reason', out4.lines.includes(NSL(ROWS, 1, 'total', CLOSED_ON)) && out4.lines.filter((l) => l.startsWith('EMBED-NODE-SLOT ')).length === 1, JSON.stringify(out4.lines));
    check('UI-WEB-491 UI-WEB-403 an instance that reaches that sample is EMBED-SOURCE-UNPARSABLE with the reason of the refusal', out4.lines.includes(`EMBED-SOURCE-UNPARSABLE ${PAGE}:2 DS-ROW default ${ROWS} node slot refused: ${CLOSED_ON}`), JSON.stringify(out4.lines));
    // The name wins when both reasons hold.
    const both = base(ownSlot.replace(a(NODE), a(`${NODE} data-ds-closed-slot="total"`)), page(inst(DEFAULT_NODE)));
    eq('UI-WEB-490 the reason is the name when both hold on one root', NSL(ROWS, 1, 'total', CLASH), (await exec(both, 'check')).lines.filter((l) => l.startsWith('EMBED-NODE-SLOT ')).join('|'));
    const pair = base(row(a(`${NODE} data-ds-closed-slot="total"`) + a(NODE)), page(inst(DEFAULT_NODE)));
    eq('UI-WEB-490 two roots, two lines: the first for the attribute, the second, which holds the name after it, for the name', `${NSL(ROWS, 1, 'total', CLOSED_ON)}|${NSL(ROWS, 1, 'total', CLASH)}`, (await exec(pair, 'check')).lines.filter((l) => l.startsWith('EMBED-NODE-SLOT ')).join('|'));
    // Judged on every sample, with no instance to reach it, sorted with the other findings, and no write for it.
    const zed = base(ROW, page(inst(DEFAULT_NODE)), [['zed', 'DS-ZED', { default: `<div data-ds="DS-ZED@1" class="zed"><span data-ds-slot="x">x</span>${a(' data-ds-slot="x"')}</div>\n` }]]);
    eq('UI-WEB-490 UI-WEB-402 the state sample of an element that nothing embeds is judged as well', `1 ${NSL(SAMPLE('zed'), 1, 'x', CLASH)}`, sum(await exec(zed, 'check')));
    eq('UI-WEB-490 UI-WEB-373 refresh fails on it and prints the same line', `1 ${NSL(SAMPLE('zed'), 1, 'x', CLASH)}`, sum(await exec(zed, 'refresh')));
    const both2 = base(ROW, page(inst(a('', 'OLD'))), [['zed', 'DS-ZED', { default: `<div data-ds="DS-ZED@1" class="zed"><span data-ds-slot="x">x</span>${a(' data-ds-slot="x"')}</div>\n` }]]);
    const before = read(both2, PAGE);
    eq('UI-WEB-490 UI-WEB-162 the line sorts with the other findings (the drift of a page that is no refused sample is still written)', `1 ${NSL(SAMPLE('zed'), 1, 'x', CLASH)}`, sum(await exec(both2, 'refresh')));
    check('UI-WEB-490 UI-WEB-373 the instance elsewhere is refreshed: only the refused sample is left as it is', read(both2, PAGE) !== before);
    const ownFile = project([['vala', 'DS-VALA', { default: VALA }], ['zed', 'DS-ZED', { default: `<div data-ds="DS-ZED@1" class="zed"><span data-ds-slot="x">x</span>${a(' data-ds-slot="x"', 'OLD')}</div>\n` }]]);
    const zedBefore = read(ownFile, SAMPLE('zed'));
    eq('UI-WEB-490 UI-WEB-373 a refused sample with a drifted instance in it fails refresh', `1 ${NSL(SAMPLE('zed'), 1, 'x', CLASH)}`, sum(await exec(ownFile, 'refresh')));
    eq('UI-WEB-490 UI-WEB-373 and is left byte for byte as it was', zedBefore, read(ownFile, SAMPLE('zed')));
    // A copy of the element reaches the same sample (UI-WEB-205, UI-WEB-263).
    const cp = base(ownSlot, page(copyOf(DEFAULT_NODE)));
    const cc = await exec(cp, 'convert');
    check('UI-WEB-491 UI-WEB-205 UI-WEB-263 a copy of the element is CONVERT-UNMATCHED with `sample unusable: node slot refused: <reason>`', cc.lines.includes(`CONVERT-UNMATCHED ${PAGE}:2 DS-ROW sample unusable: node slot refused: ${CLASH}`), JSON.stringify(cc.lines));
    // The refusal cascades like a refused closed slot: the element that embeds the row in its own sample is unusable too.
    const wrap = base(ownSlot, page('<section data-ds="DS-WRAP@1" class="wrap" data-ds-state="default">x</section>'), [['wrap', 'DS-WRAP', { default: `<section data-ds="DS-WRAP@1" class="wrap">${inst(DEFAULT_NODE)}</section>\n` }]]);
    const cw = await exec(wrap, 'check');
    check('UI-WEB-491 UI-WEB-188 the cascade: the instance in the sample of the wrapper is unusable', cw.lines.includes(`EMBED-SOURCE-UNPARSABLE ${SAMPLE('wrap')}:1 DS-ROW default ${ROWS} node slot refused: ${CLASH}`), JSON.stringify(cw.lines));
    check('UI-WEB-491 UI-WEB-188 UI-WEB-263 and so is an instance of the wrapper, with the reason of the nested sample', cw.lines.includes(`EMBED-SOURCE-UNPARSABLE ${PAGE}:2 DS-WRAP default ${SAMPLE('wrap')} node slot refused: ${CLASH}`), JSON.stringify(cw.lines));
  }

  // ---- UI-WEB-491: a fill whose element marks the same name ---------------------------------------------------------------------------------
  {
    const same = inst('<u data-ds="DS-VALC@1" class="valc" data-ds-state="default" data-ds-slot="total">C</u>');
    const root = base(ROW, page(same));
    eq('UI-WEB-491 UI-WEB-181 a fill that is an instance of an element that marks the same name as its own slot is EMBED-NO-SLOT at the instance of the row', `1 EMBED-NO-SLOT ${PAGE}:2 DS-ROW default total`, sum(await exec(root, 'check')));
    eq('UI-WEB-491 refresh leaves the instance untouched', `1 EMBED-NO-SLOT ${PAGE}:2 DS-ROW default total`, sum(await exec(root, 'refresh')));
    eq('UI-WEB-491 the page is as written', page(same), read(root, PAGE));
  }

  // ---- UI-WEB-492: the neutral form --------------------------------------------------------------------------------------------------------
  {
    const two = { default: ROW, wide: row(a(` data-ds-text="atext"${NODE}`, 'Wide')) };
    const root = base(two, page(inst(DEFAULT_NODE)));
    // The expansion of the nested instance in the second state differs from the first only inside the node.
    eq('UI-WEB-492 UI-WEB-390 two states that differ only inside the node of a node slot are EMBED-STATE-INDISTINCT', `1 EMBED-STATE-INDISTINCT ${SAMPLE('row', 'wide')}:1 DS-ROW default wide`, sum(await exec(root, 'check')));
    const changed = { default: ROW, wide: row(a(NODE)).replace('class="row"', 'class="row row-wide"') };
    eq('UI-WEB-492 UI-WEB-175 a change of a state at a place no instance owns clears it', `0 ${OK(3)}`, sum(await exec(base(changed, page(inst(DEFAULT_NODE))), 'check')));
    const plainState = { default: ROW, wide: row('<b class="vala">A</b>') };
    eq('UI-WEB-492 UI-WEB-391 a state with a node slot differs from a state with none at that place', `0 ${OK(2)}`, sum(await exec(base(plainState, page(inst(DEFAULT_NODE))), 'check')));
    eq('UI-WEB-492 and without the second state it is the same sample', `0 ${OK(2)}`, sum(await exec(base({ default: ROW }, page(inst(DEFAULT_NODE))), 'check')));
  }

  // ---- UI-WEB-488, UI-WEB-489, UI-WEB-193, UI-WEB-418: convert ----------------------------------------------------------------------------
  {
    const copies = [
      copyOf('<b data-ds="DS-VALA@1" class="vala">A</b>'),
      copyOf('<i data-ds="DS-VALB@1" class="valb">B</i>', 'Other'),
      copyOf('<em class="p">P</em>'),
      copyOf('<em class="p">P</em><em>Q</em>'),
      copyOf('text only'),
      copyOf(''),
      copyOf('<u data-ds="DS-UNKNOWN@1">U</u>'),
    ];
    const root = base(ROW, page(...copies));
    const rowBefore = read(root, ROWS);
    const dry = await exec(root, 'convert', '--dry-run');
    const lines = dry.lines;
    check('UI-WEB-488 a copy that holds the default node byte for byte converts, with no fill', lines.includes(`CONVERT-COPY ${PAGE}:2 DS-ROW default`) && lines.includes(`CONVERT-COPY ${PAGE}:2 DS-VALA default`), JSON.stringify(lines));
    check('UI-WEB-488 UI-WEB-418 a copy that holds an instance of another element, a copy or plain markup at the place converts', lines.includes(`CONVERT-COPY ${PAGE}:3 DS-ROW default`) && lines.includes(`CONVERT-COPY ${PAGE}:4 DS-ROW default`) && lines.includes(`CONVERT-COPY ${PAGE}:8 DS-ROW default`), JSON.stringify(lines));
    check('UI-WEB-488 UI-WEB-205 a copy with several elements at the place does not match: the first difference is the element', lines.includes(`CONVERT-UNMATCHED ${PAGE}:5 DS-ROW no state matches; default first differs at line 5: element em`), JSON.stringify(lines));
    check('UI-WEB-488 UI-WEB-205 a copy with only a text at the place does not match, at the place `text`', lines.includes(`CONVERT-UNMATCHED ${PAGE}:6 DS-ROW no state matches; default first differs at line 6: text`), JSON.stringify(lines));
    check('UI-WEB-488 UI-WEB-205 a copy with no node at the place does not match, at the place of the element of the sample', lines.includes(`CONVERT-UNMATCHED ${PAGE}:7 DS-ROW no state matches; default first differs at line 7: element b`), JSON.stringify(lines));
    check('UI-WEB-488 UI-WEB-198 UI-WEB-200 no mark is inferred for the place of a node slot: no CONVERT-MARK line and the sample is as it was', !lines.some((l) => l.startsWith('CONVERT-MARK ')) && read(root, ROWS) === rowBefore, JSON.stringify(lines));
    eq('UI-WEB-488 the summary counts the copies converted and the ones left', SUMMARY(0, 6, 4, 0).replace('convert ', 'convert --dry-run '), lines[lines.length - 1]);
    const run = await exec(root, 'convert');
    eq('UI-WEB-489 the real run prints what the dry run printed', dry.lines.join('|').replace('convert --dry-run ', 'convert '), run.lines.join('|'));
    const text = read(root, PAGE).split('\n');
    eq('UI-WEB-489 UI-WEB-204 a fill equal to the default node is recorded as nothing', inst(DEFAULT_NODE), text[1].trim());
    eq('UI-WEB-489 UI-WEB-178 an instance at the place gets the record where the expansion writes it, and the copy of the row an override of the name', wrote(inst(b(NODE), 'Other').replace('<span class="row__name">Other', '<span class="row__name" data-ds-text="name">Other')), text[2].trim());
    eq('UI-WEB-489 UI-WEB-202 plain markup gets it after the last attribute of its start tag, no other byte of the copy changes', wrote(inst('<em class="p" data-ds-slot="total">P</em>')), text[3].trim());
    eq('UI-WEB-489 UI-WEB-203 a copy that does not match is left as it was', copies[3], text[4].trim());
    eq('UI-WEB-489 UI-WEB-212 a copy in the fill that no state matches stays a copy, with the record on it', wrote(inst('<u data-ds="DS-UNKNOWN@1" data-ds-slot="total">U</u>')), text[7].trim());
    const second = await exec(root, 'convert');
    eq('UI-WEB-489 UI-WEB-193 a second convert changes nothing, and the copy in the fill is reported again, the record on it no instance mark of its element', `1 CONVERT-UNMATCHED ${PAGE}:5 DS-ROW no state matches; default first differs at line 5: element em|CONVERT-UNMATCHED ${PAGE}:6 DS-ROW no state matches; default first differs at line 6: text|CONVERT-UNMATCHED ${PAGE}:7 DS-ROW no state matches; default first differs at line 7: element b|CONVERT-UNMATCHED ${PAGE}:8 DS-UNKNOWN unknown element|${SUMMARY(0, 0, 4, 0)}`, sum(second));
    eq('UI-WEB-489 and the tree is as the second run left it', text.join('\n'), read(root, PAGE));
    eq('UI-WEB-489 UI-WEB-365 the converted instances pass check, the copies are unmarked', `0 ${OK(6, 4)}`, sum(await exec(root, 'check', '--release')));
  }
  {
    // A copy that fills the node slot of an instance already, with the record on it: it is judged without the record (UI-WEB-193, UI-WEB-486) and the
    // instance it becomes carries the record at the place of UI-WEB-178.
    const filled = base(ROW, page(inst('<i data-ds="DS-VALB@1" class="valb" data-ds-slot="total">B</i>')));
    const fc = await exec(filled, 'convert');
    eq('UI-WEB-193 UI-WEB-486 a copy in a node slot with the record on it is a copy to judge: it converts', `0 CONVERT-COPY ${PAGE}:2 DS-VALB default|${SUMMARY(0, 1, 0, 0)}`, sum(fc));
    eq('UI-WEB-489 UI-WEB-178 the instance carries the record straight after its state, as the expansion writes it', page(inst(b(NODE))), read(filled, PAGE));
    eq('UI-WEB-489 UI-WEB-365 it passes check, and a second convert changes nothing', `0 ${OK(3)}|0 ${SUMMARY(0, 0, 0, 0)}`, `${sum(await exec(filled, 'check', '--release'))}|${sum(await exec(filled, 'convert'))}`);
    // An instance at the place that carries owned values: the record comes after the text entries.
    const root = base(ROW, page(copyOf('<i data-ds="DS-VALB@1" class="valb">Z</i>')));
    const out = await exec(root, 'convert');
    check('UI-WEB-489 UI-WEB-178 the copy at the place that carries a text override converts, inner copy first', out.lines.includes(`CONVERT-COPY ${PAGE}:2 DS-ROW default`) && out.lines.includes(`CONVERT-COPY ${PAGE}:2 DS-VALB default`), JSON.stringify(out.lines));
    eq('UI-WEB-489 UI-WEB-178 the record stands after the state and the text entries of the instance that is the fill', wrote(page(inst('<i data-ds="DS-VALB@1" class="valb" data-ds-state="default" data-ds-text="label" data-ds-slot="total">Z</i>'))), read(root, PAGE));
    eq('UI-WEB-489 and refresh changes nothing at it', `0 ${REF(0, 3)}`, sum(await exec(root, 'refresh')));
    eq('UI-WEB-489 UI-WEB-211 nor does a second convert', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(root, 'convert')));
  }

  // ---- UI-DSG-110, UI-DSG-111, UI-DSG-112, UI-DSG-62: the text the layer gives the Designer -------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const section = style.slice(style.indexOf('<!-- id: embedded -->'));
    check('UI-DSG-110 UI-WEB-485 the text says when to write a node slot: an element places the content of its caller at a spot with no wrapper of its own, as a framework projects an element into a place', /at a spot where the component has no wrapper of its own \(the way a framework projects a caller's element into a place\)/.test(section));
    check('UI-DSG-110 it says how: the default element shown as a nested instance, data-ds-slot="<name>" on its root, with a name that the nested element does not mark as a slot itself', /you write `data-ds-slot="<name>"` on the root of that nested instance, with a name that the nested element does not mark as a slot itself/.test(section));
    check('UI-DSG-110 UI-WEB-175 it says that the whole nested node is the default and the caller replaces it, and that a slot whose content is only the children of a wrapper is marked on the wrapper as before', /The whole nested node is then the default, and a caller replaces it with an element of its own; a slot whose content is only the children of a wrapper is marked on the wrapper as before/.test(section));
    check('UI-DSG-110 UI-WEB-488 it says that no command writes a node slot and that two states that differ only inside the default node are EMBED-STATE-INDISTINCT', /No command writes a node slot, so you write it by hand, and two states that differ only inside the default node are `EMBED-STATE-INDISTINCT`/.test(section));
    check('UI-DSG-111 UI-DSG-124 UI-WEB-486 the text says how an instance fills a node slot: one element of its own with data-ds-fill and the name, or data-ds-slot where it is read, at the place of the nested node, no wrapper', /An instance fills a node slot by writing, at the place of the nested node, one element of its own that carries `data-ds-fill` with the name of the slot \(or `data-ds-slot`, where the bullet on `data-ds-fill` below says it is read\), with no wrapper around it: an instance of another element, a copy or plain markup/.test(section));
    check('UI-DSG-111 UI-WEB-487 it says that an instance with no such element has the default node, that refresh keeps the element and judges the instances in it, and that a lost attribute is drift', /An instance that writes no such element has the default node\. `refresh` keeps the element as written and judges the instances in it on their own, and an instance that lost the attribute is drift and gets the default node back/.test(section));
    check('UI-DSG-111 UI-DSG-124 UI-WEB-488 UI-WEB-531 UI-DSG-62 it says that convert matches a copy that holds exactly one element at the place and writes data-ds-fill on it, and that a copy with none or several stays unmatched', /`convert` matches a copy that holds exactly one element at that place, whatever its tag, and writes `data-ds-fill` on that element; a copy with no element there, or with several, stays unmatched/.test(section));
    check('UI-DSG-112 UI-WEB-490 the text says what EMBED-NODE-SLOT is printed for and its two reasons', section.includes('`EMBED-NODE-SLOT <file>:<line> <name> <reason>` is printed for a name that is already a slot of the element (reason `name already a slot of the element`) and for a node slot whose root also carries `data-ds-closed-slot` (reason `closed slot on a node slot`)'));
    check('UI-DSG-112 UI-WEB-491 it says that the line fails check and refresh, that each instance and copy that reaches the sample is unusable, and how it is cleared', /it fails `check` and `refresh`, it is judged for every sample on every run, and each instance and copy that reaches such a sample is unusable/.test(section) && /Clear it by renaming the node slot or by removing the attribute that clashes: the tool never guesses/.test(section));
    check('UI-DSG-112 UI-DSG-125 UI-WEB-491 it says that a fill recorded by data-ds-slot that is an instance of an element that marks the same name is EMBED-NO-SLOT, cleared by recording the fill as data-ds-fill or by renaming the node slot', /An instance whose fill, recorded by `data-ds-slot`, is an instance of an element that marks the same name as a slot of its own is `EMBED-NO-SLOT`, since one attribute would carry two slots; clear it by recording the fill as `data-ds-fill` or by renaming the node slot/.test(section));
    check('UI-DSG-112 UI-WEB-485 it says that a name that the nested element marks as a slot is the record of that nested instance, not a node slot', /A name that the nested element marks as a slot is not a node slot but the record of that nested instance, as it always was/.test(section));
  }

  finish('ui-web-embed node slot (data-ds-slot on the root of a nested instance, where its element marks no such slot, makes the whole node the default of a slot that an instance fills with one element of its own: the default node, the fill, refresh and check, convert at the place and the record it writes, EMBED-NODE-SLOT and its cascade, the same name in the fill, the neutral form, the meanings that stay, the text the Designer reads)');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
