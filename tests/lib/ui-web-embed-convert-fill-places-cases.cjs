// tests/lib/ui-web-embed-convert-fill-places-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the text entries and the owned attributes
// inside an own fill of a nested instance (Task #1348, facts UI-WEB-471 to UI-WEB-476, UI-DSG-106, and the facts they edit): the fill of a slot of a
// nested instance that is no mark of the element (closed explicitly, closed implicitly, or a name recorded on several nodes) is the element's own
// markup, and a record of the nested instance at a node inside it is a mark of the element for `check`, `refresh` and `convert`, told by its node.
// The fixture is a project of neutral elements (a field whose slot holds a line with an input, a grid and a stack that pass a slot, a heading, a
// row that embeds them, a page); no Storybook, no browser. The command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page');

const REC = ' data-ds-attr="id" data-ds-text="value-1@value"';
// The sample of the field: a label with a text mark and an owned `for`, and a slot whose default content is a line with an input that records its
// owned `id` and a text-valued `value`.
const FIELD = '<div data-ds="DS-FIELD@1" class="field"><label class="field__label" for="n-1" data-ds-attr="for" data-ds-text="label-1">Value</label><div class="field__wrap" data-ds-slot="slot-1"><div class="field__line"><input class="field__input" id="n-1" value="0"' + REC + '></div></div></div>\n';
const GRID = '<div data-ds="DS-GRID@1" class="grid" data-ds-slot="slot-1"></div>\n';
const STACK = '<div data-ds="DS-STACK@1" class="stack" data-ds-slot="slot-1"></div>\n';
const HEAD = '<h2 data-ds="DS-HEAD@1" class="head" title="T" data-ds-text="title-1@title text-1">Head</h2>\n';
const LABELED = '<div data-ds="DS-LABELED@1" class="labeled"><label class="labeled__l" for="a-1" data-ds-attr="for">Name</label><input class="labeled__i" id="a-1"></div>\n';

const fieldIn = (n, v, lbl, rec = REC, extra = '') => `<div data-ds="DS-FIELD@1" class="field" data-ds-state="default"><label class="field__label" for="n-${n}" data-ds-attr="for" data-ds-text="label-1">${lbl}</label><div class="field__wrap" data-ds-slot="slot-1"><div class="field__line"><input class="field__input" id="n-${n}" value="${v}"${rec}>${extra}</div></div></div>`;
const fieldCopy = (n, v, lbl, extra = '') => `<div data-ds="DS-FIELD@1" class="field"><label class="field__label" for="n-${n}">${lbl}</label><div class="field__wrap"><div class="field__line"><input class="field__input" id="n-${n}" value="${v}">${extra}</div></div></div>`;
const gridIn = (inner, closed) => `<div data-ds="DS-GRID@1" class="grid" data-ds-state="default" data-ds-slot="slot-1"${closed ? ' data-ds-closed-slot="slot-1"' : ''}>${inner}</div>`;
const gridCopy = (inner) => `<div data-ds="DS-GRID@1" class="grid">${inner}</div>`;
const rowIn = (inner, state = true) => `<div data-ds="DS-ROW@1" class="row"${state ? ' data-ds-state="default"' : ''}>${inner}</div>`;
const onPage = (inner) => `<main data-ds="DS-PAGE@1" class="page">\n  ${inner}\n</main>\n`;

function passport(id, name, states) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((s) => ({ name: s, sample: SAMPLE(name, s) })), events: [], textSlots: [], styles: [`${DIR(name)}/design/${name}.css`] };
}
// `elements`: name -> [ID, {state: sample text}].
function project(elements, pageText) {
  const root = tmp('ui-web-embed-fill-places');
  const all = Object.assign({ page: ['DS-PAGE', { default: onPage('') }] }, elements);
  for (const [name, [id, samples]] of Object.entries(all)) {
    put(root, `${DIR(name)}/design/${name}.json`, passport(id, name, Object.keys(samples)));
    put(root, `${DIR(name)}/design/${name}.css`, `.${name} { }\n`);
    for (const [state, text] of Object.entries(samples)) put(root, SAMPLE(name, state), text);
  }
  put(root, '.claude/ui-web.json', {});
  if (pageText !== undefined) put(root, PAGE, pageText);
  return root;
}
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function exec(root, command, ...extra) {
  const r = await embed.run(embed.parseArgs([command, '--root', root, ...extra]));
  return { code: r.code, lines: r.lines };
}
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
const unmatched = (r) => r.lines.filter((l) => l.startsWith('CONVERT-UNMATCHED'));
const marked = (r) => r.lines.filter((l) => l.startsWith('CONVERT-MARK'));
const copies = (r) => r.lines.filter((l) => l.startsWith('CONVERT-COPY')).map((l) => l.split(' ').slice(2).join(' ')).join('|');
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const CLEAN = (r) => /^0 ui-web-embed: OK \(\d+ checked, 0 unmarked\)$/.test(sum(r));

// The whole round of a converted tree: the tree is clean for check and check --release, refresh keeps every value, a second convert changes nothing.
async function settled(root, label, id) {
  const before = read(root, PAGE);
  eq(`${id} the converted tree is clean for check and check --release (${label})`, 'true|true', `${CLEAN(await exec(root, 'check'))}|${CLEAN(await exec(root, 'check', '--release'))}`);
  const rf = await exec(root, 'refresh');
  eq(`${id} refresh keeps the value of the copy at the marks and rewrites nothing (${label})`, `${before}|true`, `${read(root, PAGE)}|${rf.lines.some((l) => l.includes('(0 refreshed'))}`);
  eq(`${id} a second convert changes nothing (${label})`, `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(root, 'convert')));
}

(async () => {
  // ---- UI-WEB-471, UI-WEB-472, UI-WEB-475: shape 1, an owned `id` and a `value` entry on an input in the fill of a field inside a closed fill -------------
  {
    const row = (closed, inner) => `<div data-ds="DS-ROW@1" class="row">${gridIn(inner, closed)}</div>\n`;
    const els = { field: ['DS-FIELD', { default: FIELD }], grid: ['DS-GRID', { default: GRID }], row: ['DS-ROW', { default: row(true, fieldIn(3, 5, 'Level')) }] };
    const root = project(els, onPage(rowIn(gridCopy(fieldCopy(7, 3, 'Lvl')), false)));
    const out = await exec(root, 'convert');
    eq('UI-WEB-472 UI-WEB-475 a copy that differs at the id, the value and the label of a field in a closed fill converts, with no slot mark inferred and nothing unmatched', `0 ${SUMMARY(0, 3, 0, 0)}|`, `${out.code} ${out.lines.filter((l) => l.startsWith('ui-web-embed: convert')).join('|')}|${marked(out).join('|')}${unmatched(out).join('|')}`);
    eq('UI-WEB-475 UI-WEB-474 the instance holds the copy\'s values under the records of the sample, which stay on their nodes', onPage(rowIn(gridIn(fieldIn(7, 3, 'Lvl'), true))), read(root, PAGE));
    await settled(root, 'closed fill', 'UI-WEB-474 UI-WEB-475');
  }

  // ---- UI-WEB-471: the fill is built into the nested element's state or written in the sample of X; the slot is closed or a name that repeats --------------
  {
    const unit = '<span class="field__unit">kg</span>';
    const variants = {
      'a fill written in the sample, closed explicitly': { sample: `<div data-ds="DS-ROW@1" class="row">${gridIn(fieldIn(3, 5, 'Level', REC, unit), true)}</div>\n`, copy: rowIn(gridCopy(fieldCopy(7, 3, 'Lvl', unit)), false), want: rowIn(gridIn(fieldIn(7, 3, 'Lvl', REC, unit), true)) },
      'a fill built in, the slot name recorded on two nodes': { sample: `<div data-ds="DS-ROW@1" class="row">${gridIn(fieldIn(3, 5, 'Level'), false)}${gridIn(fieldIn(4, 6, 'Level'), false)}</div>\n`, copy: rowIn(gridCopy(fieldCopy(7, 3, 'Lvl')) + gridCopy(fieldCopy(8, 4, 'Lvl')), false), want: rowIn(gridIn(fieldIn(7, 3, 'Lvl'), false) + gridIn(fieldIn(8, 4, 'Lvl'), false)) },
    };
    for (const [what, v] of Object.entries(variants)) {
      const els = { field: ['DS-FIELD', { default: FIELD }], grid: ['DS-GRID', { default: GRID }], row: ['DS-ROW', { default: v.sample }] };
      const root = project(els, onPage(v.copy));
      const out = await exec(root, 'convert');
      check(`UI-WEB-471 UI-WEB-475 a copy converts with ${what}: no slot mark is inferred and nothing is unmatched`, unmatched(out).length === 0 && marked(out).length === 0 && /DS-ROW default/.test(copies(out)), JSON.stringify(out.lines));
      eq(`UI-WEB-474 UI-WEB-475 the instance for ${what} carries the values of the copy at every such node`, onPage(v.want), read(root, PAGE));
      await settled(root, what, 'UI-WEB-474 UI-WEB-475');
    }
  }

  // ---- UI-WEB-472: shape 2, an owned `for` on a label inside a cluster fill; shape 3, a text entry and an attribute entry on a heading in a stack fill ----
  {
    const cluster = '<div data-ds="DS-CLUSTER@1" class="cluster" data-ds-slot="slot-1"></div>\n';
    const labeledIn = (a, n) => `<div data-ds="DS-LABELED@1" class="labeled" data-ds-state="default"><label class="labeled__l" for="${a}" data-ds-attr="for">${n}</label><input class="labeled__i" id="a-1"></div>`;
    const labeledCopy = (a, n) => `<div data-ds="DS-LABELED@1" class="labeled"><label class="labeled__l" for="${a}">${n}</label><input class="labeled__i" id="a-1"></div>`;
    const clIn = (inner) => `<div data-ds="DS-CLUSTER@1" class="cluster" data-ds-state="default" data-ds-slot="slot-1">${inner}</div>`;
    const clCopy = (inner) => `<div data-ds="DS-CLUSTER@1" class="cluster">${inner}</div>`;
    const els = { labeled: ['DS-LABELED', { default: LABELED }], cluster: ['DS-CLUSTER', { default: cluster }], row: ['DS-ROW', { default: `<div data-ds="DS-ROW@1" class="row">${clIn(labeledIn('a-1', 'Name'))}${clIn(labeledIn('a-1', 'Name'))}</div>\n` }] };
    const root = project(els, onPage(rowIn(clCopy(labeledCopy('a-9', 'Name')) + clCopy(labeledCopy('a-1', 'Name')), false)));
    const out = await exec(root, 'convert');
    check('UI-WEB-472 UI-WEB-475 a copy whose label inside a cluster fill has another `for` converts', unmatched(out).length === 0 && marked(out).length === 0 && /DS-ROW default/.test(copies(out)), JSON.stringify(out.lines));
    eq('UI-WEB-474 UI-WEB-475 the instance holds the `for` of the copy and the record of the sample', onPage(rowIn(clIn(labeledIn('a-9', 'Name')) + clIn(labeledIn('a-1', 'Name')))), read(root, PAGE));
    await settled(root, 'a label in a cluster fill', 'UI-WEB-474 UI-WEB-475');

    const stack = STACK;
    const headIn = (t, x) => `<h2 data-ds="DS-HEAD@1" class="head" title="${t}" data-ds-state="default" data-ds-text="title-1@title text-1">${x}</h2>`;
    const headCopy = (t, x) => `<h2 data-ds="DS-HEAD@1" class="head" title="${t}">${x}</h2>`;
    const stIn = (inner) => `<div data-ds="DS-STACK@1" class="stack" data-ds-state="default" data-ds-slot="slot-1">${inner}</div>`;
    const stCopy = (inner) => `<div data-ds="DS-STACK@1" class="stack">${inner}</div>`;
    const els3 = { head: ['DS-HEAD', { default: HEAD }], stack: ['DS-STACK', { default: stack }], row: ['DS-ROW', { default: `<div data-ds="DS-ROW@1" class="row">${stIn(headIn('T', 'Head'))}${stIn(headIn('T', 'Head'))}</div>\n` }] };
    const root3 = project(els3, onPage(rowIn(stCopy(headCopy('Title one', 'First')) + stCopy(headCopy('Title two', 'Second')), false)));
    const out3 = await exec(root3, 'convert');
    check('UI-WEB-472 UI-WEB-475 a copy whose headings inside the fills of two stacks carry other titles and texts converts', unmatched(out3).length === 0 && marked(out3).length === 0 && /DS-ROW default/.test(copies(out3)), JSON.stringify(out3.lines));
    eq('UI-WEB-473 UI-WEB-474 the two headings record the same names `title-1` and `text-1`: two nodes, two marks, each keeps its own value', onPage(rowIn(stIn(headIn('Title one', 'First')) + stIn(headIn('Title two', 'Second')))), read(root3, PAGE));
    await settled(root3, 'two headings that record the same names', 'UI-WEB-473 UI-WEB-474');
  }

  // ---- UI-WEB-473: a mark of X with the same name outside the fill is no collision, and no record is NO-TARGET or NO-SLOT ------------------------------------
  {
    const rowSample = `<div data-ds="DS-ROW@1" class="row"><p class="row__t" data-ds-text="label-1">Row</p>${gridIn(fieldIn(3, 5, 'Level'), true)}</div>\n`;
    const els = { field: ['DS-FIELD', { default: FIELD }], grid: ['DS-GRID', { default: GRID }], row: ['DS-ROW', { default: rowSample }] };
    const mine = `<div data-ds="DS-ROW@1" class="row" data-ds-state="default" data-ds-text="label-1"><p class="row__t" data-ds-text="label-1">Mine</p>${gridIn(fieldIn(8, 9, 'Other'), true)}</div>`;
    const root = project(els, onPage(mine.replace(' data-ds-text="label-1"><p', '><p')));
    const out = await exec(root, 'check');
    eq('UI-WEB-473 an instance with its own text at a mark of X and another at a node of an own fill that records the same name is clean: no NO-TARGET, no NO-SLOT, no collision', 'true', String(CLEAN(out)) + (CLEAN(out) ? '' : ` ${JSON.stringify(out.lines)}`));
  }

  // ---- UI-WEB-474: a value that cannot be paired falls back to the default, and a difference elsewhere in the own fill is drift ----------------------------
  {
    const rowSample = `<div data-ds="DS-ROW@1" class="row">${gridIn(fieldIn(3, 5, 'Level'), true)}</div>\n`;
    const els = { field: ['DS-FIELD', { default: FIELD }], grid: ['DS-GRID', { default: GRID }], row: ['DS-ROW', { default: rowSample }] };
    // The input moved into another node of the fill: the identity of its node is another, the value pairs nothing and the default stands.
    const moved = rowIn(gridIn(fieldIn(7, 3, 'Level').replace('<div class="field__line"><input', '<div class="field__line"><i></i><input'), true));
    const root = project(els, onPage(moved));
    const c = await exec(root, 'check');
    check('UI-WEB-474 an instance whose own fill differs from the sample at a node that is no mark is drift', c.code === 1 && c.lines.some((l) => l.startsWith('EMBED-DRIFT')), JSON.stringify(c.lines));
    await exec(root, 'refresh');
    // The label is paired by its node and keeps the `for` of the instance; the input is not, so its `id` and `value` are the sample's.
    eq('UI-WEB-474 UI-WEB-432 refresh writes the sample\'s own fill, and the value that no node pairs is gone: the default of the sample stands', onPage(rowIn(gridIn(fieldIn(3, 5, 'Level').replace('for="n-3"', 'for="n-7"'), true))), read(root, PAGE));
    // A paired value that differs from the default is no drift (UI-WEB-474), and the default value is none either.
    const paired = project(els, onPage(rowIn(gridIn(fieldIn(3, 5, 'Level'), true)) + '\n  ' + rowIn(gridIn(fieldIn(3, 5, 'Level').replace('value="5"', 'value="6"'), true))));
    eq('UI-WEB-474 UI-WEB-476 an instance at the default of the sample and one with another value at the mark are both clean', 'true', String(CLEAN(await exec(paired, 'check'))));
  }

  // ---- UI-WEB-475: any other difference in the own fill keeps the copy from matching ----------------------------------------------------------------------
  {
    // Two states that differ by a node outside the marks: a copy is aligned with both, so no slot mark is inferred for it and it stays unmatched.
    const rowSample = `<div data-ds="DS-ROW@1" class="row">${gridIn(fieldIn(3, 5, 'Level'), true)}</div>\n`;
    const rowAlt = `<div data-ds="DS-ROW@1" class="row">${gridIn(fieldIn(3, 5, 'Level'), true)}<p class="row__n">x</p></div>\n`;
    const els = { field: ['DS-FIELD', { default: FIELD }], grid: ['DS-GRID', { default: GRID }], row: ['DS-ROW', { default: rowSample, alt: rowAlt }] };
    const cases = {
      'a tag': fieldCopy(7, 3, 'Lvl').replace('<div class="field__line">', '<section class="field__line">').replace('</div></div></div>', '</section></div></div>'),
      'an attribute that no declaration owns': fieldCopy(7, 3, 'Lvl').replace('<input class="field__input"', '<input class="field__input" data-x="1"'),
    };
    for (const [what, copy] of Object.entries(cases)) {
      const root = project(els, onPage(rowIn(gridCopy(copy), false)));
      const out = await exec(root, 'convert');
      check(`UI-WEB-475 UI-WEB-473 a difference in ${what} inside the own fill keeps the row from matching, as it did`, unmatched(out).some((l) => l.includes('DS-ROW no state matches')) && !read(root, PAGE).includes('data-ds-state="default"><div data-ds="DS-GRID@1"'), JSON.stringify(out.lines));
    }
  }

  // ---- UI-WEB-476: the neutral form keeps the marks of an own fill that is not closed, and empties those of a closed fill ----------------------------------
  {
    const two = (closed, v) => ({ default: `<div data-ds="DS-ROW@1" class="row">${gridIn(fieldIn(3, 5, 'Level'), closed)}${closed ? '' : gridIn(fieldIn(4, 6, 'Level'), closed)}</div>\n`, alt: `<div data-ds="DS-ROW@1" class="row">${gridIn(fieldIn(3, v, 'Level'), closed)}${closed ? '' : gridIn(fieldIn(4, 6, 'Level'), closed)}</div>\n` });
    for (const [what, closed, want] of [['an own fill that is not closed', false, false], ['a closed fill', true, true]]) {
      const els = { field: ['DS-FIELD', { default: FIELD }], grid: ['DS-GRID', { default: GRID }], row: ['DS-ROW', two(closed, 7)] };
      const root = project(els, onPage(''));
      const out = await exec(root, 'check');
      eq(`UI-WEB-476 UI-WEB-433 two states that differ only at a mark inside ${what} are ${want ? '' : 'not '}EMBED-STATE-INDISTINCT`, want, out.lines.some((l) => l.startsWith('EMBED-STATE-INDISTINCT')));
    }
  }

  // ---- UI-WEB-475, UI-WEB-476: a copy that equals the expansion at every mark converts as before, with the same line --------------------------------------
  {
    const rowSample = `<div data-ds="DS-ROW@1" class="row">${gridIn(fieldIn(3, 5, 'Level'), true)}</div>\n`;
    const els = { field: ['DS-FIELD', { default: FIELD }], grid: ['DS-GRID', { default: GRID }], row: ['DS-ROW', { default: rowSample }] };
    const asWritten = `<div data-ds="DS-ROW@1" class="row">${gridIn(fieldIn(3, 5, 'Level'), true)}</div>`;
    const root = project(els, onPage(asWritten));
    const out = await exec(root, 'convert');
    eq('UI-WEB-476 UI-WEB-475 a copy equal to the expansion converts with the same CONVERT-COPY lines and bytes', `${rowIn(gridIn(fieldIn(3, 5, 'Level'), true))}|DS-ROW default`, `${read(root, PAGE).split('\n')[1].trim()}|${copies(out).split('|').pop()}`);
  }

  // ---- UI-WEB-472, UI-WEB-474: what is no mark of an own fill stays as written and gives no finding -----------------------------------------------------
  {
    const dupRow = (a, b) => `<div data-ds="DS-ROW@1" class="row">${gridIn(a, false)}${gridIn(b, false)}</div>\n`;
    const dupInst = (a, b) => rowIn(gridIn(a, false) + gridIn(b, false));
    const plain = (n, v) => fieldIn(n, v, 'Level');
    const base = { field: ['DS-FIELD', { default: FIELD }], grid: ['DS-GRID', { default: GRID }] };
    const build = (a, b, page) => project({ ...base, row: ['DS-ROW', { default: dupRow(a, b) }] }, onPage(page));
    const clean = async (root) => CLEAN(await exec(root, 'check'));
    const drift = async (root) => { const r = await exec(root, 'check'); return r.code === 1 && r.lines.some((l) => l.startsWith('EMBED-DRIFT')) && !r.lines.some((l) => l.startsWith('EMBED-NO-TARGET') || l.startsWith('EMBED-NO-SLOT')); };

    // (a) A name that the element refuses (`class`) is no mark, but the record stays on the node as the sample writes it.
    const REF = ' data-ds-attr="id class" data-ds-text="value-1@value"';
    const refA = fieldIn(3, 5, 'Level', REF);
    const same = build(refA, plain(4, 6), dupInst(refA, plain(4, 6)));
    eq('UI-WEB-472 UI-WEB-474 an instance equal to the expansion of a sample whose record lists a refused name is clean', 'true', String(await clean(same)));
    const rf = await exec(same, 'refresh');
    eq('UI-WEB-474 refresh keeps the whole record, the refused name included, and rewrites nothing', `${onPage(dupInst(refA, plain(4, 6)))}|true`, `${read(same, PAGE)}|${rf.lines.some((l) => l.includes('(0 refreshed'))}`);
    const copyRef = project({ ...base, row: ['DS-ROW', { default: dupRow(refA, plain(4, 6)) }] }, onPage(rowIn(gridCopy(fieldCopy(7, 3, 'Lvl')) + gridCopy(fieldCopy(4, 6, 'Level')), false)));
    const cr = await exec(copyRef, 'convert');
    check('UI-WEB-472 UI-WEB-475 a copy converts through the accepted names of such a record', unmatched(cr).length === 0 && marked(cr).length === 0, JSON.stringify(cr.lines));
    eq('UI-WEB-474 the instance written for it carries the record as written, with the copy\'s id and value', onPage(dupInst(fieldIn(7, 3, 'Lvl', REF), plain(4, 6))), read(copyRef, PAGE));
    eq('UI-WEB-472 a value at the refused name is no mark: the class of the input changed in an instance is drift, and no NO-TARGET', 'true', String(await drift(build(refA, plain(4, 6), dupInst(refA.replace('class="field__input"', 'class="other"'), plain(4, 6))))));

    // (b) An entry that is no entry is no mark and no finding: a name that is no name, an attribute outside the list, text with a child element.
    const spans = {
      'a name that is no name': ['<span class="field__unit" data-ds-text="Bad_Name">kg</span>', (s) => s.replace('>kg<', '>lb<')],
      'an attribute outside the list': ['<span class="field__unit" data-ds-text="v-1@href">kg</span>', (s) => s.replace('data-ds-text="v-1@href"', 'data-ds-text="v-1@href" href="y"')],
      'a text entry on an element that holds a child element': ['<span class="field__unit" data-ds-text="u-1"><b>kg</b></span>', (s) => s.replace('<b>kg</b>', '<b>lb</b>')],
    };
    for (const [what, [span, change]] of Object.entries(spans)) {
      const a = fieldIn(3, 5, 'Level', REC, span);
      eq(`UI-WEB-472 an instance equal to the expansion is clean with ${what} in an own fill`, 'true', String(await clean(build(a, plain(4, 6), dupInst(a, plain(4, 6))))));
      eq(`UI-WEB-472 ${what} is no mark: a changed value there is drift, and no NO-TARGET`, 'true', String(await drift(build(a, plain(4, 6), dupInst(fieldIn(3, 5, 'Level', REC, change(span)), plain(4, 6))))));
    }

    // (c) A `data-ds-slot` record in an own fill is no mark.
    const slotted = fieldIn(3, 5, 'Level', REC, '<span class="field__unit" data-ds-slot="note">kg</span>');
    eq('UI-WEB-472 an instance equal to the expansion is clean with a slot record in an own fill', 'true', String(await clean(build(slotted, plain(4, 6), dupInst(slotted, plain(4, 6))))));
    eq('UI-WEB-472 a slot record in an own fill is no mark: a changed content there is drift, and no NO-SLOT', 'true', String(await drift(build(slotted, plain(4, 6), dupInst(slotted.replace('>kg<', '>lb<'), plain(4, 6))))));

    // (d) A slot that is a mark of X holds the node: its content is the fill of the instance, so no node in it is a mark and none is drift.
    const solo = project({ ...base, row: ['DS-ROW', { default: `<div data-ds="DS-ROW@1" class="row">${gridIn(plain(3, 5), false)}</div>\n` }] }, onPage(rowIn(gridIn(plain(7, 3).replace('class="field__input"', 'class="other"').replace('<div class="field__line">', '<div class="field__line"><i></i>'), false))));
    eq('UI-WEB-472 UI-WEB-471 the fill of a slot that is a mark of X is the instance\'s own: any content of it is no drift', 'true', String(await clean(solo)));
    // An instance that leaves the slot unfilled has the default of the sample there, and a value of its own at a node of that default is no mark.
    const unfilled = project({ ...base, row: ['DS-ROW', { default: `<div data-ds="DS-ROW@1" class="row">${gridIn(plain(3, 5), false)}</div>\n` }] }, onPage(rowIn(gridIn(fieldIn(7, 3, 'Lvl'), false).replace(' data-ds-slot="slot-1"', ''))));
    eq('UI-WEB-472 the default content of a slot that is a mark of X holds no mark: a value of its own there is drift', 'true', String(await drift(unfilled)));
  }

  // ---- UI-WEB-472, UI-WEB-473: a closed slot inside an own fill, and an own fill nested more than one level deep ---------------------------------------------
  {
    const BOX = '<div data-ds="DS-BOX@1" class="box"><div class="box__body" data-ds-slot="body"></div></div>\n';
    const boxIn = (inner) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">${inner}</div></div>`;
    const boxCopy = (inner) => `<div data-ds="DS-BOX@1" class="box"><div class="box__body">${inner}</div></div>`;
    // The closed slot is written by the sample of the wrapper, where an attribute of the kind is valid; the wrapper stands in the own fills of the row.
    const wrapIn = (inner) => `<div data-ds="DS-WRAP@1" class="wrap" data-ds-state="default">${boxIn(inner)}</div>`;
    const wrapCopy = (inner) => `<div data-ds="DS-WRAP@1" class="wrap">${boxCopy(inner)}</div>`;
    const WRAP = `<div data-ds="DS-WRAP@1" class="wrap">${boxIn(fieldIn(1, 0, 'Value'))}</div>\n`;
    const base = { field: ['DS-FIELD', { default: FIELD }], grid: ['DS-GRID', { default: GRID }], box: ['DS-BOX', { default: BOX }], wrap: ['DS-WRAP', { default: WRAP }] };
    const dup = (x, y) => `<div data-ds="DS-ROW@1" class="row">${gridIn(x, false)}${gridIn(y, false)}</div>\n`;
    const sampleOf = (n1, v1, n2, v2) => dup(wrapIn(fieldIn(n1, v1, 'Level')), wrapIn(fieldIn(n2, v2, 'Level')));
    const root = project({ ...base, row: ['DS-ROW', { default: sampleOf(3, 5, 4, 6) }] }, onPage(rowIn(gridCopy(wrapCopy(fieldCopy(7, 3, 'Lvl'))) + gridCopy(wrapCopy(fieldCopy(8, 4, 'Lvl'))), false)));
    const out = await exec(root, 'convert');
    check('UI-WEB-472 UI-WEB-475 a copy converts through a closed slot that stands inside an own fill', unmatched(out).length === 0 && marked(out).length === 0 && /DS-ROW default/.test(copies(out)), JSON.stringify(out.lines));
    eq('UI-WEB-474 the instance carries the copy\'s values at the marks below the closed slot', onPage(rowIn(gridIn(wrapIn(fieldIn(7, 3, 'Lvl')), false) + gridIn(wrapIn(fieldIn(8, 4, 'Lvl')), false))), read(root, PAGE));
    await settled(root, 'a closed slot inside an own fill', 'UI-WEB-474 UI-WEB-475');
    // Below a listed slot the marks are emptied by the neutral form, as every mark of a closed fill is (UI-WEB-433, UI-WEB-476).
    const two = (v) => ({ default: sampleOf(3, 5, 4, 6), alt: sampleOf(3, v, 4, 6) });
    const ind = await exec(project({ ...base, row: ['DS-ROW', two(7)] }, onPage('')), 'check');
    eq('UI-WEB-476 UI-WEB-433 two states that differ only at a mark below a closed slot inside an own fill are EMBED-STATE-INDISTINCT', true, ind.lines.some((l) => l.startsWith('EMBED-STATE-INDISTINCT')));
    // A text entry on an element that holds a child element is no mark, so a difference there keeps the two states distinct in a closed fill.
    const unit = (t) => fieldIn(3, 5, 'Level', REC, `<span class="field__unit" data-ds-text="u-1"><b>${t}</b></span>`);
    const dupU = (t) => `<div data-ds="DS-ROW@1" class="row">${gridIn(unit(t), true)}</div>\n`;
    const dist = await exec(project({ ...base, row: ['DS-ROW', { default: dupU('kg'), alt: dupU('lb') }] }, onPage('')), 'check');
    eq('UI-WEB-472 UI-WEB-174 two states that differ only in the child element of such a text entry stay distinct', false, dist.lines.some((l) => l.startsWith('EMBED-STATE-INDISTINCT')));

    // Three levels: a stack whose name repeats holds a grid that holds a field.
    const STACK = '<div data-ds="DS-STACK@1" class="stack" data-ds-slot="slot-1"></div>\n';
    const stIn = (inner) => `<div data-ds="DS-STACK@1" class="stack" data-ds-state="default" data-ds-slot="slot-1">${inner}</div>`;
    const stCopy = (inner) => `<div data-ds="DS-STACK@1" class="stack">${inner}</div>`;
    const deep = (a, b) => `<div data-ds="DS-ROW@1" class="row">${stIn(gridIn(a, false))}${stIn(gridIn(b, false))}</div>\n`;
    const droot = project({ ...base, stack: ['DS-STACK', { default: STACK }], row: ['DS-ROW', { default: deep(fieldIn(3, 5, 'Level'), fieldIn(4, 6, 'Level')) }] }, onPage(rowIn(stCopy(gridCopy(fieldCopy(7, 3, 'Lvl'))) + stCopy(gridCopy(fieldCopy(8, 4, 'Lvl'))), false)));
    const dout = await exec(droot, 'convert');
    check('UI-WEB-472 UI-WEB-475 a copy converts through an own fill nested three levels deep', unmatched(dout).length === 0 && marked(dout).length === 0 && /DS-ROW default/.test(copies(dout)), JSON.stringify(dout.lines));
    eq('UI-WEB-474 the instance carries the copy\'s values at the marks three levels down', onPage(rowIn(stIn(gridIn(fieldIn(7, 3, 'Lvl'), false)) + stIn(gridIn(fieldIn(8, 4, 'Lvl'), false)))), read(droot, PAGE));
    await settled(droot, 'three levels', 'UI-WEB-474 UI-WEB-475');
  }

  // ---- UI-DSG-106: the text the Designer reads -----------------------------------------------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const bullet = style.split('\n').find((l) => l.startsWith('* **A fill the element owns without the attribute')) || '';
    check('UI-DSG-106 UI-WEB-471 it tells which fill is an own fill: listed, closed implicitly, or a slot name recorded on several nodes, built in or written', /listed in `data-ds-closed-slot`/.test(bullet) && /closed implicitly/.test(bullet) && /recorded on several nodes/.test(bullet) && /built into the state sample of the nested element or written in the sample of the element/.test(bullet), bullet.slice(0, 200));
    check('UI-DSG-106 UI-WEB-472 UI-WEB-473 it says a text entry and an owned attribute there are marks of the element, told by node and never counted, no EMBED-NO-TARGET', /are marks of the element, to any depth/.test(bullet) && /told by its node in the fill and never by its name/.test(bullet) && /never counted/.test(bullet) && /`EMBED-NO-TARGET` or `EMBED-NO-SLOT`/.test(bullet));
    check('UI-DSG-106 UI-WEB-474 UI-WEB-475 it says refresh keeps the value, check finds no drift, convert writes the copy\'s value and any other difference leaves the copy unmatched', /`refresh` keeps it and `check` finds no drift/.test(bullet) && /writes the copy's value into the instance/.test(bullet) && /any other difference in the fill keeps the copy from matching/.test(bullet));
    check('UI-DSG-106 UI-WEB-476 it says two states that differ only at such a mark stay distinct outside a closed fill', /stay distinct, as no mark of it is emptied there/.test(bullet));
  }

  finish('ui-web-embed fill places: the marks inside an own fill (UI-WEB-471 to UI-WEB-476) hold');
})();
