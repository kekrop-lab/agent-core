// tests/lib/ui-web-embed-fill-record-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the record of the fill of a node slot or a template slot, `data-ds-fill`
// (Task #1364; facts UI-WEB-525 to UI-WEB-534, UI-DSG-124 to UI-DSG-127, and the facts they edit, named in the label of each case: UI-WEB-176, UI-WEB-178,
// UI-WEB-193, UI-WEB-486, UI-WEB-489, UI-WEB-491, UI-WEB-494, UI-WEB-495, UI-WEB-513, UI-WEB-516, UI-WEB-518, UI-DSG-111, UI-DSG-112, UI-DSG-120): `data-ds-fill="<name>"` on
// the element that stands where the nested node of a node slot, or the template of a template slot, stands in the expansion is the record of the fill, independent
// of the `data-ds-slot` of the element's own sample, so an instance of an element that marks a slot on its root can fill a slot of another element. The cases are the
// fill of a node slot and of a template slot with both records on one element (equal names and different ones), what `refresh` and `check` do with it and the order of
// the records, the v2.60.0 form `data-ds-slot` that is still read where it is unambiguous and the `EMBED-NO-SLOT` of the ambiguous one, the refusals of `data-ds-fill`,
// `convert` writing `data-ds-fill` and never rewriting a form into the other, the places (an own fill, a closed fill, the fill of an open slot), the sample that
// holds a `data-ds-fill` of a nested instance, and the text the layer gives the Designer. The fixture is a project of neutral elements (values A to E, a row with a node
// slot, a card with a content slot and a template slot, a panel with a template slot in a closed fill, a page); no Storybook, no browser. The command runs in
// process. Node core only.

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

function passport(id, dir, states) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}

// The values. A and B carry a text mark on the root; C marks the slot `total` on its root (the name of the node slot of the row), D marks the slot `body` on its root
// (a name that differs from it), E marks the slot `extra` on its root (the name of the template slot of the card).
const VALA = '<b data-ds="DS-VALA@1" class="vala" data-ds-text="atext">A</b>\n';
const VALB = '<i data-ds="DS-VALB@1" class="valb" data-ds-text="label">B</i>\n';
const VALC = '<u data-ds="DS-VALC@1" class="valc" data-ds-slot="total">C</u>\n';
const VALD = '<s data-ds="DS-VALD@1" class="vald" data-ds-slot="body">D</s>\n';
const VALE = '<p data-ds="DS-VALE@1" class="vale" data-ds-slot="extra">E</p>\n';
const a = (rec = '', text = 'A') => `<b data-ds="DS-VALA@1" class="vala" data-ds-state="default"${rec}>${text}</b>`;
const b = (rec = '', text = 'B') => `<i data-ds="DS-VALB@1" class="valb" data-ds-state="default"${rec}>${text}</i>`;
const c = (rec = '', text = 'C') => `<u data-ds="DS-VALC@1" class="valc" data-ds-state="default"${rec}>${text}</u>`;
const d = (rec = '', text = 'D') => `<s data-ds="DS-VALD@1" class="vald" data-ds-state="default"${rec}>${text}</s>`;
const e = (rec = '', text = 'E') => `<p data-ds="DS-VALE@1" class="vale" data-ds-state="default"${rec}>${text}</p>`;
const NODE = ' data-ds-slot="total"';
const FILL = ' data-ds-fill="total"';
const SLOT = ' data-ds-slot="total"';

// The row: a text mark and a node slot `total`, a nested instance of the value A that stands where the row places its caller's element.
const ROW = `<div data-ds="DS-ROW@1" class="row"><span class="row__name" data-ds-text="name">Name</span>${a(NODE)}</div>\n`;
const row = (n, name = 'Name') => `<div data-ds="DS-ROW@1" class="row" data-ds-state="default"><span class="row__name">${name}</span>${n}</div>`;
const rowCopy = (n, name = 'Name') => `<div data-ds="DS-ROW@1" class="row"><span class="row__name">${name}</span>${n}</div>`;
// The card: a text mark, a content slot `body` and a template slot `extra`.
const CARD = '<article data-ds="DS-CARD@1" class="card">\n  <h3 class="card__title" data-ds-text="title">Title</h3>\n  <div class="card__body" data-ds-slot="body">Body</div>\n  <template data-ds-slot="extra"></template>\n</article>\n';
const card = (tail, body = '<div class="card__body">Body</div>') => `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  <h3 class="card__title">Title</h3>\n  ${body}${tail}\n</article>`;
const cardCopy = (tail) => `<article data-ds="DS-CARD@1" class="card">\n  <h3 class="card__title">Title</h3>\n  <div class="card__body">Body</div>${tail}\n</article>`;
const page = (...lines) => `<main data-ds="DS-PAGE@1" class="page">\n${lines.map((l) => `  ${l}`).join('\n')}\n</main>\n`;

function project(elements, files = {}) {
  const root = tmp('ui-web-embed-fill-record');
  for (const [dir, id, states] of elements) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), Object.keys(states)));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    for (const [name, text] of Object.entries(states)) put(root, SAMPLE(dir, name), text);
  }
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(files)) put(root, rel, content);
  return root;
}
const VALUES = [['vala', 'DS-VALA', { default: VALA }], ['valb', 'DS-VALB', { default: VALB }], ['valc', 'DS-VALC', { default: VALC }], ['vald', 'DS-VALD', { default: VALD }], ['vale', 'DS-VALE', { default: VALE }]];
// The values, the row and the card, and a page with `pageSample`.
const base = (pageSample, more = [], files = {}) => project([...VALUES, ['row', 'DS-ROW', { default: ROW }], ['card', 'DS-CARD', { default: CARD }], ['page', 'DS-PAGE', { default: pageSample }], ...more], files);

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function exec(root, command, ...extra) {
  try {
    const r = await embed.run(embed.parseArgs([command, '--root', root, ...extra]));
    return { code: r.code, lines: r.lines };
  } catch (err) {
    if (err instanceof UsageError) return { code: 2, lines: [err.message] };
    throw err;
  }
}
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
const OK = (n, u = 0) => `0 ui-web-embed: OK (${n} checked, ${u} unmarked)`;
const REF = (r, u) => `0 ui-web-embed: OK (${r} refreshed, ${u} unchanged)`;
const SUMMARY = (em, cp, u, am) => `ui-web-embed: convert ${em} elements marked, ${cp} copies converted, ${u} unmatched, ${am} ambiguous`;
const NOSLOT = (line, id, slot) => `1 EMBED-NO-SLOT ${PAGE}:${line} ${id} default ${slot}`;
const nodeLines = (r) => r.lines.filter((l) => l.startsWith('EMBED-NODE-SLOT ')).join('|');
// check, refresh and a second refresh on the page `text` of a fresh project: the page must stay byte for byte.
async function stays(label, ids, text, checked, more = []) {
  const root = base(text, more);
  eq(`${ids} ${label}: check finds no drift`, OK(checked), sum(await exec(root, 'check')));
  eq(`${ids} ${label}: refresh keeps every byte, and a second refresh changes nothing`, `${REF(0, checked)}|${text}|${REF(0, checked)}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}|${sum(await exec(root, 'refresh'))}`);
  return root;
}
// The finding `want` for the page `text`, which `refresh` leaves untouched.
async function refused(label, ids, text, want, more = []) {
  const root = base(text, more);
  eq(`${ids} ${label}: check says ${want}`, want, sum(await exec(root, 'check')));
  const before = read(root, PAGE);
  const out = await exec(root, 'refresh');
  eq(`${ids} UI-WEB-181 ${label}: refresh exits 1 with the same finding and leaves the page untouched`, `${want}|${before}`, `${sum(out)}|${read(root, PAGE)}`);
}

(async () => {
  // ---- UI-WEB-525, UI-WEB-526, UI-WEB-529, UI-WEB-530: the fill of a node slot by an instance that marks a slot on its root ----------------------
  {
    // The instance of the value C records its own content slot `total` and the fill of the node slot `total` of the row: two records of one name on one element.
    await stays('a node slot filled by an instance of an element that marks the same name on its root (data-ds-slot and data-ds-fill, equal names)', 'UI-WEB-525 UI-WEB-526 UI-WEB-176', page(row(c(`${SLOT}${FILL}`, 'Mine'))), 3);
    // The names differ: the value D marks `body`.
    await stays('the same with different names (the root slot is the record of the filling instance, data-ds-fill the fill)', 'UI-WEB-526 UI-WEB-176', page(row(d(' data-ds-slot="body" data-ds-fill="total"', 'Mine'))), 3);
    // An instance that marks no slot on its root carries data-ds-fill alone.
    await stays('a node slot filled by an instance with data-ds-fill alone', 'UI-WEB-525 UI-WEB-486', page(row(b(FILL))), 3);
    await stays('a node slot filled by plain markup with data-ds-fill', 'UI-WEB-525 UI-WEB-486', page(row('<em class="p" data-ds-fill="total">P</em>')), 2);
    // The record is no record of the element that carries it: the text override of the filling instance is judged as for any instance.
    await stays('the filling instance holds a text override, the fill record after the text entries', 'UI-WEB-525 UI-WEB-178', page(row(b(' data-ds-text="label" data-ds-fill="total"', 'Z'))), 3);
    // The default node: nothing at the place, no record anywhere.
    await stays('an instance that fills nothing has the default node', 'UI-WEB-529', page(row(a())), 2);

    // The order of the records of an instance (UI-WEB-178): after data-ds-slot, before data-ds-closed-slot; any other order is drift, which refresh writes right.
    const wrong = page(row(c(`${FILL}${SLOT}`, 'Mine')));
    const root = base(wrong);
    eq('UI-WEB-529 UI-WEB-178 data-ds-fill before data-ds-slot is drift', `1 EMBED-DRIFT ${PAGE}:2 DS-VALC default`, sum(await exec(root, 'check')));
    eq('UI-WEB-529 UI-WEB-178 refresh writes data-ds-fill after data-ds-slot, and a second refresh changes nothing', `${REF(1, 2)}|${page(row(c(`${SLOT}${FILL}`, 'Mine')))}|${REF(0, 3)}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}|${sum(await exec(root, 'refresh'))}`);

    // An instance that lost the record is drift: the default node comes back (UI-WEB-529), and the filling instance stays an instance with the records of its own.
    const lost = base(page(row(c(SLOT, 'Mine'))));
    eq('UI-WEB-529 UI-WEB-161 an instance whose element carries only the data-ds-slot of the filling instance fills nothing: it is EMBED-NO-SLOT, not drift', NOSLOT(2, 'DS-ROW', 'total'), sum(await exec(lost, 'check')));
    const gone = base(page(row(b('', 'Z'))));
    eq('UI-WEB-529 UI-WEB-161 an element at the place that carries neither record is drift', `1 EMBED-DRIFT ${PAGE}:2 DS-ROW default`, sum(await exec(gone, 'check')));
    await exec(gone, 'refresh');
    eq('UI-WEB-529 UI-WEB-487 refresh writes the default node over the element, with no record', page(row(a())), read(gone, PAGE));

    // The fill is opaque to the row, and the instances in it are judged on their own with the row as their parent (UI-WEB-530, UI-WEB-179).
    const stale = base(page(row(`<i data-ds="DS-VALB@1" class="valb" data-ds-state="default" data-ds-text="label"${FILL}>B</i>`.replace('class="valb"', 'class="valb" title="x"'))));
    eq('UI-WEB-530 UI-WEB-179 a stale instance in the fill is drift of that instance, whose own parent is the row', `1 EMBED-DRIFT ${PAGE}:2 DS-VALB default`, sum(await exec(stale, 'check')));
  }

  // ---- UI-WEB-525, UI-WEB-526, UI-WEB-529: the fill of a template slot -----------------------------------------------------------------------------
  {
    const EF = ' data-ds-fill="extra"';
    await stays('a template slot filled by an instance that marks the same name on its root (data-ds-slot and data-ds-fill, equal names)', 'UI-WEB-525 UI-WEB-526 UI-WEB-513', page(card(`\n  ${e(` data-ds-slot="extra"${EF}`, 'Mine')}`)), 3);
    await stays('a template slot filled by plain markup with data-ds-fill', 'UI-WEB-525 UI-WEB-513', page(card('\n  <em class="more" data-ds-fill="extra">E</em>')), 2);
    await stays('a template slot filled by an instance with a different root slot (the record of the instance is data-ds-slot, the fill data-ds-fill)', 'UI-WEB-526 UI-WEB-513', page(card(`\n  ${d(` data-ds-slot="body"${EF}`, 'Mine')}`)), 3);
    await stays('a template slot that nothing fills is written as nothing', 'UI-WEB-529 UI-WEB-514', page(card('')), 2);
    const none = base(page(card('\n  <em class="more">STALE</em>')));
    eq('UI-WEB-529 UI-WEB-161 an element at the template that carries no record fills nothing: drift', `1 EMBED-DRIFT ${PAGE}:2 DS-CARD default`, sum(await exec(none, 'check')));
    await exec(none, 'refresh');
    eq('UI-WEB-529 UI-WEB-514 refresh writes nothing at the place', page(card('')), read(none, PAGE));
    // Two elements side by side that carry the names of two template slots take no position: the fill is found by its name and place.
    const wrongOrder = base(page(card(`\n  ${e(` data-ds-slot="extra"${EF}`, 'Mine')}`).replace('data-ds-slot="extra" data-ds-fill="extra"', 'data-ds-fill="extra" data-ds-slot="extra"')));
    eq('UI-WEB-529 UI-WEB-178 the order of the records holds for a template slot as well: data-ds-fill before data-ds-slot is drift', `1 EMBED-DRIFT ${PAGE}:5 DS-VALE default`, sum(await exec(wrongOrder, 'check')));
  }

  // ---- UI-WEB-527, UI-WEB-530: the v2.60.0 form data-ds-slot, read where it is unambiguous ---------------------------------------------------------
  {
    await stays('a node slot filled with data-ds-slot by an instance that marks no slot of that name (the v2.60.0 form) passes check and refresh unchanged', 'UI-WEB-527 UI-WEB-530 UI-WEB-486', page(row(b(NODE))), 3);
    await stays('the same with plain markup', 'UI-WEB-527 UI-WEB-530 UI-WEB-486', page(row('<em class="p" data-ds-slot="total">P</em>')), 2);
    await stays('a template slot filled with data-ds-slot (the v2.60.0 form)', 'UI-WEB-527 UI-WEB-530 UI-WEB-513', page(card('\n  <em class="more" data-ds-slot="extra">E</em>')), 2);
    // An instance of an element that marks the name on its root: the one attribute carries two slots, so EMBED-NO-SLOT, and data-ds-fill clears it.
    await refused('a node slot filled by data-ds-slot alone by an instance of an element that marks the name on its root', 'UI-WEB-527 UI-WEB-491 UI-WEB-516', page(row(c(SLOT, 'Mine'))), NOSLOT(2, 'DS-ROW', 'total'));
    await refused('a template slot filled by data-ds-slot alone by an instance of an element that marks the name on its root', 'UI-WEB-527 UI-WEB-516 UI-WEB-491', page(card(`\n  ${e(' data-ds-slot="extra"', 'Mine')}`)), NOSLOT(2, 'DS-CARD', 'extra'));
    // data-ds-fill clears the finding.
    const cleared = await stays('the same fill recorded as data-ds-fill is clean', 'UI-WEB-527 UI-WEB-526', page(row(c(`${SLOT}${FILL}`, 'Mine'))), 3);
    check('UI-WEB-527 the clearing keeps the page as written', read(cleared, PAGE).includes('data-ds-slot="total" data-ds-fill="total"'));
  }

  // ---- UI-WEB-528: what data-ds-fill refuses --------------------------------------------------------------------------------------------------
  {
    await refused('a name the sample does not mark at all', 'UI-WEB-528 UI-WEB-181', page(row(b(' data-ds-fill="other"'))), NOSLOT(2, 'DS-ROW', 'other'));
    await refused('the name of a content slot (a content slot is filled by data-ds-slot only)', 'UI-WEB-528 UI-WEB-175', page(card('', '<div class="card__body" data-ds-fill="body">Body</div>')), NOSLOT(2, 'DS-CARD', 'body'));
    // UI-WEB-535, UI-WEB-528: a stray beside a fill of the same slot, or a second stray of the same name, records the slot twice.
    const STRAY = '<em data-ds-fill="total">x</em>';
    await refused('a node slot with its fill and a stray data-ds-fill of the same name', 'UI-WEB-535 UI-WEB-528', page(row(b(FILL)).replace('</div>', `${STRAY}</div>`)), NOSLOT(2, 'DS-ROW', 'total'));
    await refused('a node slot with two stray data-ds-fill of the same name', 'UI-WEB-535 UI-WEB-528', page(row(a()).replace('</div>', `${STRAY}${STRAY}</div>`)), NOSLOT(2, 'DS-ROW', 'total'));
    await refused('a template slot with its fill and a stray data-ds-fill of the same name', 'UI-WEB-535 UI-WEB-528', page(card('\n  <em data-ds-fill="extra">E</em>').replace('</h3>', '</h3>\n  <em data-ds-fill="extra">x</em>')), NOSLOT(2, 'DS-CARD', 'extra'));
    // UI-WEB-535: a data-ds-fill with the name of a slot at no place of it records nothing: drift, removed by refresh.
    const strays = [
      ['a node slot name on an element at no place of the node', page(row(a()).replace('</div>', '<em data-ds-fill="total">x</em></div>')), page(row(a()))],
      ['a template slot name on an element at no place of the template', page(card('').replace('</h3>', '</h3>\n  <em data-ds-fill="extra">x</em>')), page(card(''))],
    ];
    for (const [what, text, want] of strays) {
      const root = base(text);
      eq(`UI-WEB-535 UI-WEB-161 ${what}: check reports the drift of the instance`, `1 EMBED-DRIFT ${PAGE}:2 DS-${text.includes('"extra"') ? 'CARD' : 'ROW'} default`, sum(await exec(root, 'check')));
      eq(`UI-WEB-535 UI-WEB-529 UI-WEB-155 ${what}: refresh removes it, and a second refresh changes nothing`, `${want}|${want}|0 ${REF(0, 2).slice(2)}`, `${(await exec(root, 'refresh'), read(root, PAGE))}|${read(root, PAGE)}|${sum(await exec(root, 'refresh'))}`);
    }
    await refused('a slot recorded twice by data-ds-fill on two elements (a template slot)', 'UI-WEB-528 UI-WEB-189 UI-WEB-516', page(card('\n  <em data-ds-fill="extra">E</em>\n  <em data-ds-fill="extra">F</em>')), NOSLOT(2, 'DS-CARD', 'extra'));
    await refused('a slot recorded by data-ds-fill on one element and by data-ds-slot on another (a template slot)', 'UI-WEB-528 UI-WEB-189 UI-WEB-527', page(card('\n  <em data-ds-fill="extra">E</em>\n  <em data-ds-slot="extra">F</em>')), NOSLOT(2, 'DS-CARD', 'extra'));
    await refused('a slot recorded by both forms on one plain element (a node slot)', 'UI-WEB-528 UI-WEB-189 UI-WEB-527', page(row('<em data-ds-slot="total" data-ds-fill="total">P</em>')), NOSLOT(2, 'DS-ROW', 'total'));
    await refused('a node slot recorded by data-ds-fill on one element and data-ds-slot on a second element at the place (two elements)', 'UI-WEB-528 UI-WEB-527', page(row(`${b(FILL)}${b(NODE)}`)), NOSLOT(2, 'DS-ROW', 'total'));
  }

  // ---- UI-WEB-531, UI-WEB-532, UI-WEB-193: convert writes data-ds-fill and never rewrites a form into the other -------------------------------------
  {
    const run = async (text, more = []) => {
      const root = base(text, more);
      const before = read(root, ROWS) + read(root, SAMPLE('card'));
      const out = await exec(root, 'convert');
      return { root, out, before };
    };
    // A copy of the row that holds a copy of the value C, whose content differs from the default: the copy becomes an instance of C that records its own slot and the fill.
    const one = await run(page(rowCopy('<u data-ds="DS-VALC@1" class="valc">Other</u>')));
    eq('UI-WEB-531 UI-WEB-489 UI-WEB-178 a copy at the node slot that is an instance with its own root slot gets data-ds-fill, after data-ds-slot', `${page(row(c(`${SLOT}${FILL}`, 'Other')))}|${SUMMARY(0, 2, 0, 0)}`, `${read(one.root, PAGE)}|${one.out.lines.filter((l) => l.startsWith('ui-web-embed: convert')).join('|')}`);
    eq('UI-WEB-532 UI-WEB-204 the converted tree passes check --release, and a second convert and a refresh change nothing', `${OK(3)}|0 ${SUMMARY(0, 0, 0, 0)}|${REF(0, 3)}`, `${sum(await exec(one.root, 'check', '--release'))}|${sum(await exec(one.root, 'convert'))}|${sum(await exec(one.root, 'refresh'))}`);
    eq('UI-WEB-531 UI-WEB-488 convert writes no mark into a sample', one.before, read(one.root, ROWS) + read(one.root, SAMPLE('card')));
    // Plain markup: after the last attribute of its start tag (UI-WEB-202).
    const plain = await run(page(rowCopy('<em class="p">P</em>')));
    eq('UI-WEB-531 UI-WEB-202 UI-WEB-203 plain markup at the node slot gets data-ds-fill after its last attribute, no other byte changes', page(row('<em class="p" data-ds-fill="total">P</em>')), read(plain.root, PAGE));
    // An instance at the place that is a copy first (a copy of another element that marks no slot on its root): the record stands at the place of UI-WEB-178.
    const inner = await run(page(rowCopy('<i data-ds="DS-VALB@1" class="valb">B</i>')));
    eq('UI-WEB-531 UI-WEB-197 UI-WEB-178 a copy of another element at the place is converted first, and the record stands after its state', page(row(b(FILL))), read(inner.root, PAGE));
    // A template slot: one element, and the one with its own root slot.
    const tpl = await run(page(cardCopy('\n  <p data-ds="DS-VALE@1" class="vale">Mine</p>')));
    eq('UI-WEB-531 UI-WEB-518 UI-WEB-178 a copy of an element that marks the name of the template slot on its root: both records, in that order', `${page(card(`\n  ${e(' data-ds-slot="extra" data-ds-fill="extra"', 'Mine')}`))}|${SUMMARY(0, 2, 0, 0)}`, `${read(tpl.root, PAGE)}|${tpl.out.lines.filter((l) => l.startsWith('ui-web-embed: convert')).join('|')}`);
    eq('UI-WEB-532 the converted card passes check --release, and a second convert changes nothing', `${OK(3)}|0 ${SUMMARY(0, 0, 0, 0)}`, `${sum(await exec(tpl.root, 'check', '--release'))}|${sum(await exec(tpl.root, 'convert'))}`);
    const tplPlain = await run(page(cardCopy('\n  <em class="more">E</em>')));
    eq('UI-WEB-531 UI-WEB-518 UI-WEB-202 plain markup at a template slot gets data-ds-fill after its last attribute', page(card('\n  <em class="more" data-ds-fill="extra">E</em>')), read(tplPlain.root, PAGE));
    const tplNone = await run(page(cardCopy('')));
    eq('UI-WEB-531 UI-WEB-204 a copy with nothing at the template slot is recorded as nothing', page(card('')), read(tplNone.root, PAGE));
    const dflt = await run(page(rowCopy(a())));
    eq('UI-WEB-531 UI-WEB-204 a copy that holds the default node is recorded as nothing', page(row(a())), read(dflt.root, PAGE));

    // convert changes only copies and never turns one form into the other (UI-WEB-532).
    const oldForm = page(row(b(NODE)), card('\n  <em class="more" data-ds-slot="extra">E</em>'));
    const keep = await run(oldForm);
    eq('UI-WEB-532 UI-WEB-203 a fill that an instance holds as data-ds-slot (the v2.60.0 form) is left as written', `${oldForm}|0 ${SUMMARY(0, 0, 0, 0)}`, `${read(keep.root, PAGE)}|${sum(keep.out)}`);
    const newForm = page(row(c(`${SLOT}${FILL}`, 'Mine')), card('\n  <em class="more" data-ds-fill="extra">E</em>'));
    const keepNew = await run(newForm);
    eq('UI-WEB-532 UI-WEB-203 a fill that an instance holds as data-ds-fill is left as written', `${newForm}|0 ${SUMMARY(0, 0, 0, 0)}`, `${read(keepNew.root, PAGE)}|${sum(keepNew.out)}`);
    // The copy in a recorded fill: data-ds-fill is no instance mark of the element that carries it, so it is a copy that convert judges and turns into an instance.
    const inFill = await run(page(row('<i data-ds="DS-VALB@1" class="valb" data-ds-fill="total">B</i>')));
    eq('UI-WEB-532 UI-WEB-193 UI-WEB-212 an element tagged data-ds that carries data-ds-fill and no instance mark is a copy: converted, the record kept after its state', `${page(row(b(FILL)))}|${SUMMARY(0, 1, 0, 0)}`, `${read(inFill.root, PAGE)}|${inFill.out.lines.filter((l) => l.startsWith('ui-web-embed: convert')).join('|')}`);
    // A copy at the node slot of the old form: the v2.60.0 record that the copy holds is kept, and the instance passes check (never rewritten).
    const oldCopy = await run(page(row('<i data-ds="DS-VALB@1" class="valb" data-ds-slot="total">B</i>')));
    eq('UI-WEB-532 UI-WEB-527 a copy that holds the v2.60.0 record of the slot keeps it, converted to an instance that passes check', `${page(row(b(NODE)))}|${OK(3)}`, `${read(oldCopy.root, PAGE)}|${sum(await exec(oldCopy.root, 'check', '--release'))}`);
  }

  // ---- UI-WEB-533: the places ------------------------------------------------------------------------------------------------------------------
  {
    // Inside the fill of an open slot of the card: the row there is an instance nested in the fill, and its data-ds-fill is its own.
    const openFill = page(card('', `<div class="card__body" data-ds-slot="body">${row(b(FILL))}</div>`));
    await stays('a data-ds-fill inside the fill of an open slot belongs to the instance nested there', 'UI-WEB-533 UI-WEB-190', openFill, 4);
    // The same name is no slot of the card, and no finding of the card.
    await stays('the name it carries is no slot of the card: the card is no EMBED-NO-SLOT for it', 'UI-WEB-533', page(card('', `<div class="card__body" data-ds-slot="body">${row(b(' data-ds-fill="extra"'))}</div>`).replace('data-ds-fill="extra"', 'data-ds-fill="total"')), 4);
    // The content slot default: no record inside it is a record of the card.
    const stale = base(page(card('', `<div class="card__body" data-ds-slot="body">${row(`<i data-ds="DS-VALB@1" class="valb" title="x" data-ds-state="default"${FILL}>B</i>`)}</div>`)));
    eq('UI-WEB-533 UI-WEB-179 the nested row is judged on its own: an instance in its fill that differs from its expansion is drift of that instance', `1 EMBED-DRIFT ${PAGE}:4 DS-VALB default`, sum(await exec(stale, 'check')));
  }

  // ---- UI-WEB-533: inside a closed fill -------------------------------------------------------------------------------------------------------
  {
    const BOX = '<div data-ds="DS-BOX@1" class="box"><div class="box__body" data-ds-slot="body">Empty</div></div>\n';
    const closedBox = (inner) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">${inner}</div></div>`;
    const LEAD = '<p class="panel__lead">Lead</p>';
    const TPL = '<template data-ds-slot="extra"></template>';
    const PANEL = `<section data-ds="DS-PANEL@1" class="panel">\n  ${closedBox(`${LEAD}\n    ${TPL}\n  `)}\n</section>\n`;
    const panel = (fill) => `<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  ${closedBox(`${LEAD}${fill === '' ? '' : `\n    ${fill}`}\n  `)}\n</section>`;
    const more = [['box', 'DS-BOX', { default: BOX }], ['panel', 'DS-PANEL', { default: PANEL }]];
    const filled = page(panel('<em class="more" data-ds-fill="extra">E</em>'));
    await stays('a template slot in a closed fill is filled by data-ds-fill', 'UI-WEB-533 UI-WEB-512 UI-WEB-519', filled, 3, more);
    await stays('the same with an instance that marks the name on its root', 'UI-WEB-533 UI-WEB-526', page(panel(e(' data-ds-slot="extra" data-ds-fill="extra"', 'Mine'))), 4, more);
    await refused('the v2.60.0 form by an instance that marks the name on its root is EMBED-NO-SLOT there too', 'UI-WEB-533 UI-WEB-527', page(panel(e(' data-ds-slot="extra"', 'Mine'))), NOSLOT(2, 'DS-PANEL', 'extra'), more);
    const stale = base(page(panel('<em class="more">E</em>')), more);
    eq('UI-WEB-533 UI-WEB-529 an element with no record at the place of a template in a closed fill is drift', `1 EMBED-DRIFT ${PAGE}:2 DS-PANEL default`, sum(await exec(stale, 'check')));
    await exec(stale, 'refresh');
    eq('UI-WEB-533 UI-WEB-514 refresh writes nothing at the place', page(panel('')), read(stale, PAGE));
    // A plain slot of the sample (UI-WEB-499) is filled by data-ds-slot only: a data-ds-fill with its name is EMBED-NO-SLOT.
    const AREA = '<div class="panel__area" data-ds-slot="area">Default</div>';
    const PANEL2 = `<section data-ds="DS-PANEL2@1" class="panel2">\n  ${closedBox(AREA)}\n</section>\n`;
    const panel2 = (area) => `<section data-ds="DS-PANEL2@1" class="panel2" data-ds-state="default">\n  ${closedBox(area)}\n</section>`;
    const more2 = [...more, ['panel2', 'DS-PANEL2', { default: PANEL2 }]];
    await stays('a plain slot filled by data-ds-slot, the way it was', 'UI-WEB-528 UI-WEB-499', page(panel2('<div class="panel__area" data-ds-slot="area">Mine</div>')), 4, more2);
    await refused('a plain slot named by data-ds-fill', 'UI-WEB-528 UI-WEB-499', page(panel2('<div class="panel__area" data-ds-fill="area">Default</div>')), NOSLOT(2, 'DS-PANEL2', 'area'), more2);
    // A sibling in the closed fill that records a content slot of its own under the name of the template slot is no filler of the template: it takes its position among its
    // siblings, so the template and its fill are found at their place (UI-WEB-519, UI-WEB-526).
    const OWN = e(' data-ds-slot="extra"', 'Own');
    const PANEL3 = `<section data-ds="DS-PANEL3@1" class="panel3">\n  ${closedBox(`${OWN}\n    ${TPL}\n  `)}\n</section>\n`;
    const panel3 = (fill) => `<section data-ds="DS-PANEL3@1" class="panel3" data-ds-state="default">\n  ${closedBox(`${OWN}${fill === '' ? '' : `\n    ${fill}`}\n  `)}\n</section>`;
    const more3 = [...more, ['panel3', 'DS-PANEL3', { default: PANEL3 }]];
    await stays('a sibling that records the template name as its own slot is no filler: the fill is found at the template', 'UI-WEB-536 UI-WEB-519 UI-WEB-527', page(panel3('<em class="more" data-ds-fill="extra">E</em>')), 6, more3);
    await stays('the same with no fill at the template', 'UI-WEB-536 UI-WEB-529', page(panel3('')), 6, more3);
    const copy3 = page(`<section data-ds="DS-PANEL3@1" class="panel3">\n  <div data-ds="DS-BOX@1" class="box"><div class="box__body">${OWN.replace(' data-ds-state="default" data-ds-slot="extra"', '')}\n    <em class="more">E</em>\n  </div></div>\n</section>`);
    const root3 = base(copy3, more3);
    await exec(root3, 'convert');
    eq('UI-WEB-536 UI-WEB-531 convert writes data-ds-fill on the element at the template, the sibling with the same name as its own slot left as it is', page(panel3('<em class="more" data-ds-fill="extra">E</em>')), read(root3, PAGE));
    // convert in the closed fill
    const copy = page(`<section data-ds="DS-PANEL@1" class="panel">\n  <div data-ds="DS-BOX@1" class="box"><div class="box__body">${LEAD}\n    <p data-ds="DS-VALE@1" class="vale">Mine</p>\n  </div></div>\n</section>`);
    const root = base(copy, more);
    const out = await exec(root, 'convert');
    eq('UI-WEB-533 UI-WEB-531 convert writes data-ds-fill at the place in a closed fill, after data-ds-slot', page(panel(e(' data-ds-slot="extra" data-ds-fill="extra"', 'Mine'))), read(root, PAGE));
    eq('UI-WEB-533 UI-WEB-532 the result passes check --release and a second convert changes nothing', `${OK(4)}|0 ${SUMMARY(0, 0, 0, 0)}`, `${sum(await exec(root, 'check', '--release'))}|${sum(await exec(root, 'convert'))}`);
    check('UI-WEB-533 the copies were converted', out.lines.some((l) => l.includes('DS-PANEL default')) && out.lines.some((l) => l.includes('DS-VALE default')), JSON.stringify(out.lines));
  }

  // ---- UI-WEB-533: inside an own fill (a node slot in the fill of a slot of a nested instance that the element closes) ------------------------
  {
    const GRID = '<div data-ds="DS-GRID@1" class="grid" data-ds-slot="slot-1"></div>\n';
    const grid = (inner) => `<div data-ds="DS-GRID@1" class="grid" data-ds-state="default" data-ds-slot="slot-1" data-ds-closed-slot="slot-1">${inner}</div>`;
    const gridCopy = (inner) => `<div data-ds="DS-GRID@1" class="grid">${inner}</div>`;
    const HOLD = `<div data-ds="DS-HOLD@1" class="hold">${grid(a(NODE))}</div>\n`;
    const hold = (inner) => `<div data-ds="DS-HOLD@1" class="hold" data-ds-state="default">${grid(inner)}</div>`;
    const holdCopy = (inner) => `<div data-ds="DS-HOLD@1" class="hold">${gridCopy(inner)}</div>`;
    const more = [['grid', 'DS-GRID', { default: GRID }], ['hold', 'DS-HOLD', { default: HOLD }]];
    await stays('a node slot in an own fill filled with data-ds-fill by an instance that marks the same name on its root', 'UI-WEB-533 UI-WEB-494 UI-WEB-526', page(hold(c(`${SLOT}${FILL}`, 'Mine'))), 5, more);
    await stays('the default node in the own fill: no record anywhere', 'UI-WEB-533 UI-WEB-494', page(hold(a())), 5, more);
    await stays('the v2.60.0 form of an own fill is still read where it is unambiguous', 'UI-WEB-533 UI-WEB-527 UI-WEB-494', page(hold(b(NODE))), 5, more);
    const stale = base(page(hold('<i data-ds="DS-VALB@1" class="valb" data-ds-state="default">B</i>')), more);
    eq('UI-WEB-533 UI-WEB-529 an element with no record at the place of the node is drift: the default node comes back', `1 EMBED-DRIFT ${PAGE}:2 DS-HOLD default`, sum(await exec(stale, 'check')));
    await exec(stale, 'refresh');
    eq('UI-WEB-533 UI-WEB-487 refresh writes the default node with no record', page(hold(a())), read(stale, PAGE));
    const root = base(page(holdCopy('<u data-ds="DS-VALC@1" class="valc">Other</u>')), more);
    await exec(root, 'convert');
    eq('UI-WEB-533 UI-WEB-495 UI-WEB-531 convert writes data-ds-fill at the place inside the own fill', page(hold(c(`${SLOT}${FILL}`, 'Other'))), read(root, PAGE));
    eq('UI-WEB-533 UI-WEB-532 the result passes check --release and a second convert changes nothing', `${OK(5)}|0 ${SUMMARY(0, 0, 0, 0)}`, `${sum(await exec(root, 'check', '--release'))}|${sum(await exec(root, 'convert'))}`);
  }

  // ---- UI-WEB-534: in a sample data-ds-fill is the record of a nested instance and no mark of the element ----------------------------------------
  {
    // The sample of the wrap holds an instance of the row whose node slot is filled by data-ds-fill: the wrap has no slot for it and no EMBED-NODE-SLOT.
    const WRAP = `<section data-ds="DS-WRAP@1" class="wrap">${row(b(FILL))}</section>\n`;
    const more = [['wrap', 'DS-WRAP', { default: WRAP }]];
    const wrapInst = `<section data-ds="DS-WRAP@1" class="wrap" data-ds-state="default">${row(b(FILL))}</section>`;
    const root = base(page(wrapInst), more);
    eq('UI-WEB-534 UI-WEB-485 UI-WEB-490 a data-ds-fill in a sample is no node slot and no EMBED-NODE-SLOT: the sample and an instance of it are clean', OK(4), sum(await exec(root, 'check')));
    eq('UI-WEB-534 no command prints EMBED-NODE-SLOT for it', '', nodeLines(await exec(root, 'check')));
    // It adds no name to the slots of the wrap: an instance of the wrap that fills `total` names no slot of the wrap.
    const wrong = base(page(`<section data-ds="DS-WRAP@1" class="wrap" data-ds-state="default">${row(b(FILL))}</section>`.replace('</section>', '<em data-ds-fill="total">x</em></section>')), more);
    eq('UI-WEB-534 UI-WEB-525 the name that the nested instance records is no slot of the wrap: EMBED-NO-SLOT for an instance of the wrap that writes it', NOSLOT(2, 'DS-WRAP', 'total'), sum(await exec(wrong, 'check')));
    const stale = base(page(wrapInst.replace('class="row"', 'class="row old"')), more);
    eq('UI-WEB-534 UI-WEB-530 the nested row in the sample is judged as any record of a nested instance: a stale one is drift of the instance of the wrap', `1 EMBED-DRIFT ${PAGE}:2 DS-WRAP default`, sum(await exec(stale, 'check')));
  }

  // ---- UI-DSG-111, UI-DSG-112, UI-DSG-120, UI-DSG-124 to UI-DSG-127: the text the layer gives the Designer -----------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const start = style.indexOf('**The fill of a node slot or a template slot: `data-ds-fill`.**');
    const section = style.slice(start, style.indexOf('\n', start));
    check('UI-DSG-124 the bullet on data-ds-fill exists in the embedded section, after the template slot', start > style.indexOf('**A place that takes at most one element of the caller and has no default: a template slot.**') && style.indexOf('<!-- id: embedded -->') < start);
    check('UI-DSG-124 UI-WEB-525 the text says that an instance fills a node slot or a template slot with one element of its own that carries data-ds-fill and the name, no wrapper', /An instance fills a node slot or a template slot by writing, at the place of the nested node or of the template, one element of its own that carries `data-ds-fill="<name>"` with the name of the slot, with no wrapper around it/.test(section));
    check('UI-DSG-124 UI-WEB-529 it says that refresh keeps the element, that a lost attribute is drift and gets the default node or nothing, and that the same holds in an own fill and a closed fill', /`refresh` keeps the element as written, an instance that lost the attribute is drift and gets the default node back \(nothing, for a template slot\), and the same holds inside an own fill and inside a closed fill/.test(section));
    check('UI-DSG-124 UI-WEB-531 it says that convert writes data-ds-fill on the element that a copy holds at the place, for every fill, and that a second run changes nothing', /`convert` writes `data-ds-fill` on the element that a copy holds at such a place, for every fill, whether or not the element marks a slot on its root, and a second run changes nothing/.test(section));
    check('UI-DSG-125 UI-WEB-526 the text says that data-ds-fill is independent of data-ds-slot, each read for its own meaning, equal names too', /`data-ds-fill` is independent of `data-ds-slot`, so one element may carry both, each read for its own meaning: when the filling element is an instance of an element that marks a slot on its root, its `data-ds-slot` is the record of that instance and its `data-ds-fill` is the fill of the slot of the element being filled, with equal names too/.test(section));
    check('UI-DSG-125 UI-WEB-527 it says that data-ds-slot alone on such an instance is EMBED-NO-SLOT, left untouched, cleared by writing data-ds-fill', /`data-ds-slot` alone with the name of a node slot or a template slot on such an instance is `EMBED-NO-SLOT`, left untouched, and you clear it by writing the fill as `data-ds-fill`/.test(section));
    check('UI-DSG-126 UI-WEB-527 UI-WEB-530 the text says that data-ds-slot is still a fill where the element marks no slot of that name, and that such an instance passes check and refresh unchanged', /is still a fill when the element marks no slot of that name on its root, and such an instance passes `check` and `refresh` unchanged/.test(section));
    check('UI-DSG-126 UI-WEB-529 UI-WEB-532 it says that neither refresh nor convert rewrites one form into the other', /neither `refresh` nor `convert` rewrites one form of the record into the other, so write `data-ds-fill` by hand where you want it/.test(section));
    check('UI-DSG-127 UI-WEB-528 the text says that a data-ds-fill with a name that is no node slot or template slot is EMBED-NO-SLOT, a content or plain slot being filled by data-ds-slot only, and so is one slot recorded twice', /A `data-ds-fill` with a name that is no node slot or template slot of the element is `EMBED-NO-SLOT` \(a content slot or a plain slot is filled by `data-ds-slot` only\), and so is one slot recorded twice, by `data-ds-fill` or by both forms, each left untouched/.test(section));
    check('UI-DSG-127 UI-WEB-534 it says that a data-ds-fill in a sample marks no slot of the element and prints no EMBED-NODE-SLOT', /A `data-ds-fill` in a sample marks no slot of the element and prints no `EMBED-NODE-SLOT`, since it is the record of a nested instance/.test(section));
  }

  finish('ui-web-embed fill record (data-ds-fill names the node slot or template slot that an element fills, independent of data-ds-slot: an instance that marks a slot on its root fills a slot of another element; refresh, check and convert, the v2.60.0 form still read, the refusals, every place, the sample, and the text the layer gives the Designer)');
})();
