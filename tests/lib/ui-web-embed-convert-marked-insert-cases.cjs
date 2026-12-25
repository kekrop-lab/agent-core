// tests/lib/ui-web-embed-convert-marked-insert-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the candidates of a copy that no single
// state matches (facts UI-WEB-458 to UI-WEB-463, UI-DSG-102): a node that a state inserts or changes is compared with the copy as the expansion
// of an instance would write it (the text of a text mark, a marked attribute value, an owned attribute and the records of the marks are the
// copy's own), any other difference still disqualifies the state, and a copy that shows some but not all of the changes of a state is
// `CONVERT-UNMATCHED` with the difference to the nearest state and the note `state <S> dropped at <place>`, which ranks before `states conflict`. The command runs in process on a fixture
// project of neutral elements (a field, a paragraph with class states, a page); no Storybook, no browser. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish, readText } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state) => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page', 'default');
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const at = (n) => `${PAGE}:${n}`;

// A field: a label and an input, then what a state adds after them. Its states, in the order of the palette: `min` sets an attribute of the
// input; `error` inserts a message whose text is marked and whose `id` is owned; `link` inserts a link whose `title` is a marked attribute value;
// `req` sets an attribute of the input, an owned attribute on the label and the record of that declaration; `rich` makes three changes (two
// attributes of the input and a hint inserted after it); `noted` sets an attribute and inserts a note whose text is marked; `slotted` sets an
// attribute and inserts a box with a slot.
const inp = (attrs = '') => `<input class="fld__in" id="f" type="text"${attrs}>`;
const LABEL = '<label class="fld__lb" for="f">Name</label>';
const fld = ({ label = LABEL, input = inp(), tail = '' } = {}) => `<div data-ds="DS-FLD@1" class="fld">${label}${input}${tail}</div>`;
const ERR = '<p class="fld__err" data-ds-text="msg" id="e1" data-ds-attr="id">Required</p>';
const LNK = '<a class="fld__lnk" title="a" data-ds-text="txt lnk@title">Go</a>';
const REQ_LABEL = '<label class="fld__lb" for="f" dir="ltr" data-ds-attr="dir">Name</label>';
const HINT = '<small class="fld__hint">Hint</small>';
const FLD = {
  default: `${fld()}\n`,
  min: `${fld({ input: inp(' min="0"') })}\n`,
  error: `${fld({ tail: ERR })}\n`,
  link: `${fld({ tail: LNK })}\n`,
  req: `${fld({ label: REQ_LABEL, input: inp(' required') })}\n`,
  rich: `${fld({ input: inp(' placeholder="p" maxlength="9"'), tail: HINT })}\n`,
  noted: `${fld({ input: inp(' step="2"'), tail: '<p class="fld__note" data-ds-text="nt">Note</p>' })}\n`,
  slotted: `${fld({ input: inp(' step="1"'), tail: '<div class="fld__box" data-ds-slot="body"><i>x</i></div>' })}\n`,
  // `retext` changes the text of the label and sets an attribute; `gone` removes the label and sets an attribute; `lead` sets an attribute
  // and inserts a text node.
  retext: `${fld({ label: LABEL.replace('>Name<', '>Other<'), input: inp(' readonly') })}\n`,
  gone: `${fld({ label: '', input: inp(' autofocus') })}\n`,
  lead: `${fld({ input: inp(' step="3"'), tail: 'Unit' })}\n`,
};
// A paragraph with class states: `a` and `b` set the `title` differently, `d` and `h` each add two classes.
const cnf = (cls, title) => `<p data-ds="DS-CNF@1" class="${cls}" title="${title}">x</p>\n`;
const CNF = { default: cnf('cf', '0'), a: cnf('cf cf-a', '1'), b: cnf('cf cf-b', '2'), d: cnf('cf cf-d cf-y cf-e', '0'), h: cnf('cf cf-h cf-i', '0') };
// An element with one state of change only (`same` equals the base): it has no sets (UI-WEB-461).
const one = (attrs) => `<input data-ds="DS-ONE@1" class="on" type="text"${attrs}>\n`;
const ONE = { default: one(''), same: one(''), only: one(' required min="0"') };
const ELEMENTS = [['fld', 'DS-FLD', FLD], ['cnf', 'DS-CNF', CNF], ['one', 'DS-ONE', ONE]];

function passport(id, dir, names) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: names.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}
function project(files = {}, only = null) {
  const root = tmp('ui-web-embed-convert-marked-insert');
  for (const [dir, id, states] of ELEMENTS) {
    if (only !== null && !only.includes(id)) continue;
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), Object.keys(states)));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    for (const [name, text] of Object.entries(states)) put(root, SAMPLE(dir, name), text);
  }
  put(root, `${DIR('page')}/design/page.json`, passport('DS-PAGE', DIR('page'), ['default']));
  put(root, `${DIR('page')}/design/page.css`, '.page { }\n');
  put(root, PAGE, '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n');
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(files)) put(root, rel, content);
  return root;
}
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
const exec = async (root, command, args = []) => {
  const r = await embed.refresh(embed.parseArgs([command, '--root', root, ...args]));
  return { code: r.code, lines: r.lines };
};
const conv = (root) => exec(root, 'convert');
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
// The first line of the run for the copy on line 3 of the page.
const first = async (inner, id = 'DS-FLD') => {
  const root = project({ [PAGE]: page(inner) }, [id]);
  const r = await conv(root);
  return { root, r, line: r.lines[0] };
};
const unmatched = (reason, id = 'DS-FLD') => `CONVERT-UNMATCHED ${at(3)} ${id} ${reason}`;
// UI-WEB-597: the difference to the nearest state first, the dropped state as a second note.
const noted = (near, place, note, id = 'DS-FLD') => unmatched(`no state matches; ${near} first differs at line 3: ${place}; ${note}`, id);
const MIN = ' min="0"';
const MSG = (text = 'Bad', id = 'e9') => `<p class="fld__err" id="${id}">${text}</p>`;

(async () => {
  // ---- UI-WEB-458 UI-WEB-459 UI-WEB-463: the minimal reproduction ---------------------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page(fld({ input: inp(MIN), tail: MSG() })) }, ['DS-FLD']);
    const r = await conv(root);
    eq('UI-WEB-458 UI-WEB-459 a copy of the states `min` and `error` whose message has another text and another id than the sample of `error` is converted: the message of the state is compared as its expansion writes it', `0 CONVERT-COPY ${at(3)} DS-FLD min,error|${SUMMARY(0, 1, 0, 0)}`, sum(r));
    eq('UI-WEB-463 UI-WEB-204 the instance names both states in the order of the palette and carries the text and the id of the copy in its records, every other byte kept', page(`<div data-ds="DS-FLD@1" class="fld" data-ds-state="min error">${LABEL}${inp(MIN)}<p class="fld__err" data-ds-text="msg" id="e9" data-ds-attr="id">Bad</p></div>`), read(root, PAGE));
    eq('UI-WEB-463 UI-WEB-229 the copy is the expansion of its instance: the refresh writes nothing', '0 ui-web-embed: OK (0 refreshed, 1 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-463 the instance passes check --release', '0 ui-web-embed: OK (1 checked, 0 unmarked)', sum(await exec(root, 'check', ['--release'])));
    eq('UI-WEB-463 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root)));
  }

  // ---- UI-WEB-458 UI-WEB-459: the places of the marks are the copy's own ----------------------------------------------------------------------------
  {
    const same = await first(fld({ input: inp(MIN), tail: '<p class="fld__err" id="e1">Required</p>' }));
    eq('UI-WEB-458 a copy whose message equals the sample at the marks is converted as well', `0 CONVERT-COPY ${at(3)} DS-FLD min,error|${SUMMARY(0, 1, 0, 0)}`, sum(same.r));
    const noId = await first(fld({ input: inp(MIN), tail: '<p class="fld__err">Bad</p>' }));
    eq('UI-WEB-458 UI-WEB-254 an owned attribute is the copy\'s own by presence: a message with no id is converted', `0 CONVERT-COPY ${at(3)} DS-FLD min,error|${SUMMARY(0, 1, 0, 0)}`, sum(noId.r));
    eq('UI-WEB-463 the instance of it carries no record of the id', page(`<div data-ds="DS-FLD@1" class="fld" data-ds-state="min error">${LABEL}${inp(MIN)}<p class="fld__err" data-ds-text="msg">Bad</p></div>`), read(noId.root, PAGE));
    const link = await first(fld({ input: inp(MIN), tail: '<a class="fld__lnk" title="other">Elsewhere</a>' }));
    eq('UI-WEB-458 a marked attribute value (`lnk@title`) and the text of the link are the copy\'s own', `0 CONVERT-COPY ${at(3)} DS-FLD min,link|${SUMMARY(0, 1, 0, 0)}`, sum(link.r));
    eq('UI-WEB-463 the instance records the value and the text of the copy', page(`<div data-ds="DS-FLD@1" class="fld" data-ds-state="min link">${LABEL}${inp(MIN)}<a class="fld__lnk" title="other" data-ds-text="txt lnk@title">Elsewhere</a></div>`), read(link.root, PAGE));
    // `req` changes an attribute of the input, an owned attribute of the label and the record that declares it (UI-WEB-459)
    const rec = await first(fld({ input: inp(`${MIN} required`) }));
    eq('UI-WEB-459 the record `data-ds-attr` that a state changes on another node is no ground to drop it: the label of the copy has no title and no record', `0 CONVERT-COPY ${at(3)} DS-FLD min,req|${SUMMARY(0, 1, 0, 0)}`, sum(rec.r));
    const own = await first(fld({ label: '<label class="fld__lb" for="f" dir="rtl">Name</label>', input: inp(`${MIN} required`) }));
    eq('UI-WEB-459 UI-WEB-254 the owned attribute of that node, another value in the copy, is the copy\'s own', `0 CONVERT-COPY ${at(3)} DS-FLD min,req|${SUMMARY(0, 1, 0, 0)}`, sum(own.r));
    eq('UI-WEB-463 the instance of it records the dir of the copy', page(`<div data-ds="DS-FLD@1" class="fld" data-ds-state="min req"><label class="fld__lb" for="f" data-ds-attr="dir" dir="rtl">Name</label>${inp(`${MIN} required`)}</div>`), read(own.root, PAGE));
    eq('UI-WEB-463 and passes check --release', '0 ui-web-embed: OK (1 checked, 0 unmarked)', sum(await exec(own.root, 'check', ['--release'])));
  }

  // ---- UI-WEB-460: any other difference in the node still disqualifies the state ----------------------------------------------------------------------
  {
    const noState = (reason) => /^CONVERT-UNMATCHED \S+ DS-FLD no state matches; /.test(reason);
    const cases = [
      ['the tag of the node', fld({ input: inp(MIN), tail: '<div class="fld__err" id="e9">Bad</div>' })],
      ['a class of the node, which no mark frees', fld({ input: inp(MIN), tail: '<p class="fld__other" id="e9">Bad</p>' })],
      ['an attribute the sample does not have and no mark frees', fld({ input: inp(MIN), tail: '<p class="fld__err" role="alert" id="e9">Bad</p>' })],
      ['a child element in the text of a marked element', fld({ input: inp(MIN), tail: '<p class="fld__err" id="e9"><b>Bad</b></p>' })],
      ['the number of the nodes inserted', fld({ input: inp(MIN), tail: `${MSG()}${MSG('Again', 'e8')}` })],
      ['the position of the insert', fld({ input: inp(MIN), label: `${LABEL}${MSG()}` })],
      ['the text of a node no mark covers', fld({ input: inp(MIN), tail: '<small class="fld__err">Required</small>' })],
    ];
    for (const [what, copy] of cases) {
      const r = await first(copy);
      check(`UI-WEB-460 a copy that differs from the inserted node of \`error\` by ${what} does not show it: it is not converted, and the reason is no dropped state (no change of the state holds)`, r.r.code === 1 && noState(r.line) && !r.line.includes('dropped') && !r.r.lines.join('|').includes('CONVERT-COPY'), sum(r.r));
    }
    const deep = await first(fld({ input: inp(MIN), tail: '<p class="fld__err" id="e9">Bad</p>' }));
    eq('UI-WEB-460 the control: with no such difference the copy is converted', `0 CONVERT-COPY ${at(3)} DS-FLD min,error|${SUMMARY(0, 1, 0, 0)}`, sum(deep.r));

    // A state with other changes that the copy shows: the inserted node that differs is then the change that does not hold (UI-WEB-461)
    const RICH = ' placeholder="p" maxlength="9"';
    const differs = [
      ['the tag', '<div class="fld__hint">Hint</div>', 'element div'],
      ['a class', '<small class="fld__hint2">Hint</small>', 'attribute class'],
      ['an attribute the sample has not', '<small class="fld__hint" role="note">Hint</small>', 'attribute role'],
      ['a text no mark covers', '<small class="fld__hint">Other</small>', 'text'],
      ['a child element', '<small class="fld__hint"><b>Hint</b></small>', 'element b'],
      ['the number of the nodes', `${HINT}${HINT}`, 'element small'],
    ];
    for (const [what, tail, place] of differs) {
      const r = await first(fld({ input: inp(RICH), tail }));
      eq(`UI-WEB-460 UI-WEB-461 a node inserted that differs by ${what} is a change of the state that does not hold`, noted('rich', place, 'state rich dropped at node root+2'), r.line);
    }
    const moved = await first(fld({ label: `${LABEL}${HINT}`, input: inp(RICH) }));
    eq('UI-WEB-460 UI-WEB-461 the position of the insert is part of the change', noted('default', 'element small', 'state rich dropped at node root+2'), moved.line);
    const kept = await first(fld({ input: inp(`${MIN} step="2"`), tail: '<p class="fld__note"><b>x</b></p>' }));
    eq('UI-WEB-460 the text of a text mark is text: a child element in it is a difference that disqualifies the state', noted('min', 'attribute step', 'state noted dropped at node root+2'), kept.line);
    const text = await first(fld({ input: inp(`${MIN} step="2"`), tail: '<p class="fld__note">Any text</p>' }));
    eq('UI-WEB-458 UI-WEB-463 a marked text of the copy is its own: the same state is a candidate and the copy is converted', `0 CONVERT-COPY ${at(3)} DS-FLD min,noted|${SUMMARY(0, 1, 0, 0)}`, sum(text.r));
    const slot = await first(fld({ input: inp(`${MIN} step="1"`), tail: '<div class="fld__box"><u>one</u><b>two</b></div>' }));
    eq('UI-WEB-458 UI-WEB-463 the content of a slot of the state is the copy\'s own', `0 CONVERT-COPY ${at(3)} DS-FLD min,slotted|${SUMMARY(0, 1, 0, 0)}`, sum(slot.r));
    eq('UI-WEB-463 the instance of it carries the fill of the copy', page(`<div data-ds="DS-FLD@1" class="fld" data-ds-state="min slotted">${LABEL}${inp(`${MIN} step="1"`)}<div class="fld__box" data-ds-slot="body"><u>one</u><b>two</b></div></div>`), read(slot.root, PAGE));
  }

  // ---- UI-WEB-461 UI-WEB-243: a state that the copy shows in part is dropped ---------------------------------------------------------------------------
  {
    const one = await first(fld({ input: inp(' placeholder="p"') }));
    eq('UI-WEB-461 a copy that shows one of three changes of `rich` (the others do not hold) is CONVERT-UNMATCHED with the state and the first place in byte order that does not hold: `attribute root.1 maxlength` before `node root+2`', `1 ${noted('default', 'attribute placeholder', 'state rich dropped at attribute root.1 maxlength')}|${SUMMARY(0, 0, 1, 0)}`, sum(one.r));
    eq('UI-WEB-461 the copy is left as it is', page(fld({ input: inp(' placeholder="p"') })), read(one.root, PAGE));
    const two = await first(fld({ input: inp(' placeholder="p" maxlength="9"') }));
    eq('UI-WEB-461 UI-WEB-243 the place of an inserted node is `node <parent>+<position>`', noted('rich', 'element small', 'state rich dropped at node root+2'), two.line);
    const hint = await first(fld({ tail: HINT }));
    eq('UI-WEB-461 of the places that do not hold the first in byte order is named, not the first change', noted('default', 'element small', 'state rich dropped at attribute root.1 maxlength'), hint.line);
    const none = await first(fld({ input: inp(' type="email"') }));
    check('UI-WEB-461 a state none of whose changes holds is not dropped: the reason is the nearest state', /^CONVERT-UNMATCHED \S+ DS-FLD no state matches; /.test(none.line) && !none.line.includes('dropped'), none.line);
    const part = await first(fld({ input: inp(`${MIN} placeholder="p"`) }));
    eq('UI-WEB-461 a state is dropped though another state is a candidate of the copy', noted('min', 'attribute placeholder', 'state rich dropped at attribute root.1 maxlength'), part.line);

    // the other kinds of place (UI-WEB-243)
    const retext = await first(fld({ input: inp(' readonly') }));
    eq('UI-WEB-461 UI-WEB-243 the place of a changed text is `text <path>`', noted('default', 'attribute readonly', 'state retext dropped at text root.0.0'), retext.line);
    const gone = await first(fld({ input: inp(' autofocus') }));
    eq('UI-WEB-461 UI-WEB-243 the place of a removed node is `node <path>`', noted('default', 'attribute autofocus', 'state gone dropped at node root.0'), gone.line);
    const unit = await first(fld({ input: inp(' step="3"'), tail: 'Unit' }));
    eq('UI-WEB-244 a text node that the copy inserts as the state does is the same change: the copy is converted as the state', `0 CONVERT-COPY ${at(3)} DS-FLD lead|${SUMMARY(0, 1, 0, 0)}`, sum(unit.r));
    const other = await first(fld({ input: inp(' step="3"'), tail: 'Other' }));
    eq('UI-WEB-460 UI-WEB-461 an inserted text that differs is a change that does not hold', noted('lead', 'text', 'state lead dropped at node root+2'), other.line);
    const kindA = await first(fld({ input: inp(' step="3"'), tail: '<b>Unit</b>' }));
    eq('UI-WEB-460 UI-WEB-461 an element where the state inserts a text node is a difference of the node kind', noted('lead', 'element b', 'state lead dropped at node root+2'), kindA.line);
    const kindB = await first(fld({ input: inp(' placeholder="p" maxlength="9"'), tail: 'Hint' }));
    eq('UI-WEB-460 UI-WEB-461 a text node where the state inserts an element is a difference of the node kind', noted('rich', 'text', 'state rich dropped at node root+2'), kindB.line);

    // an element with one state of change has no sets: its reasons are those of before (UI-WEB-461)
    const alone = await first('<input data-ds="DS-ONE@1" class="on" type="text" required>', 'DS-ONE');
    check('UI-WEB-461 a copy that shows part of the changes of the only state of change of its element is not dropped: the reason stays the nearest state', (/^CONVERT-UNMATCHED \S+ DS-ONE no state matches; /.test(alone.line) && !alone.line.includes('dropped')), alone.line);
  }

  // ---- UI-WEB-462 UI-WEB-236 UI-WEB-367: the rank of the dropped state and the conflict --------------------------------------------------------------
  {
    const cp = (cls) => `<p data-ds="DS-CNF@1" class="${cls}" title="0">x</p>`;
    const conflict = await first(cp('cf cf-a cf-b'), 'DS-CNF');
    eq('UI-WEB-462 UI-WEB-236 with no state dropped the reason is the conflict, as before', unmatched('states conflict at attribute root title: a,b', 'DS-CNF'), conflict.line);
    const dropped = await first(cp('cf cf-a cf-b cf-d'), 'DS-CNF');
    eq('UI-WEB-462 UI-WEB-367 a state that the copy shows in part (`d`: one class of three) is named before the conflict of the candidates; the first place in byte order, `class cf-e`', noted('a', 'root class (expected "cf cf-a", found "cf cf-a cf-b cf-d")', 'state d dropped at class cf-e', 'DS-CNF'), dropped.line);
    const both = await first(cp('cf cf-a cf-b cf-d cf-h'), 'DS-CNF');
    eq('UI-WEB-461 the first dropped state in the order of the palette is named', noted('a', 'root class (expected "cf cf-a", found "cf cf-a cf-b cf-d cf-h")', 'state d dropped at class cf-e', 'DS-CNF'), both.line);
    const later = await first(cp('cf cf-a cf-b cf-h'), 'DS-CNF');
    eq('UI-WEB-462 a state none of whose changes holds (`d`) never hides the conflict or the state that is dropped: `h` is named', noted('a', 'root class (expected "cf cf-a", found "cf cf-a cf-b cf-h")', 'state h dropped at class cf-i', 'DS-CNF'), later.line);
    const full = await first(cp('cf cf-a cf-b cf-d cf-y cf-e'), 'DS-CNF');
    eq('UI-WEB-462 a state that the copy shows in full is a candidate and not dropped: the conflict of all candidates is named', unmatched('states conflict at attribute root title: a,b', 'DS-CNF'), full.line);
    eq('UI-WEB-461 the copy and the summary: it counts as unmatched', `1 ${noted('a', 'root class (expected "cf cf-a", found "cf cf-a cf-b cf-d")', 'state d dropped at class cf-e', 'DS-CNF')}|${SUMMARY(0, 0, 1, 0)}`, sum(dropped.r));
  }

  // ---- UI-WEB-463: a copy that converts without the rule converts to the same bytes ---------------------------------------------------------------------
  {
    const copy = fld({ input: inp(` min="0" placeholder="p" maxlength="9"`), tail: HINT });
    const root = project({ [PAGE]: page(copy, fld({ input: inp(MIN) })) }, ['DS-FLD']);
    const r = await conv(root);
    eq('UI-WEB-463 UI-WEB-231 a copy of the sets that equals the sample bytes at every inserted node, and a copy of one state, are converted as before', `0 CONVERT-COPY ${at(3)} DS-FLD min,rich|CONVERT-COPY ${at(4)} DS-FLD min|${SUMMARY(0, 2, 0, 0)}`, sum(r));
    eq('UI-WEB-463 the bytes written are the instance names and nothing else', page(copy.replace('class="fld"', 'class="fld" data-ds-state="min rich"'), fld({ input: inp(MIN) }).replace('class="fld"', 'class="fld" data-ds-state="min"')), read(root, PAGE));
  }

  // ---- UI-DSG-102: the text the layer gives the Designer ---------------------------------------------------------------------------------------------
  {
    const style = readText(path.join(fx.repo, 'stack', 'ui-web', 'style.md'));
    const section = style.slice(style.indexOf('<!-- id: embedded -->'), style.indexOf('<!-- id: baselines -->'));
    check('UI-DSG-102 the text says a copy that no set matches and that shows some but not all of the changes of a state is `CONVERT-UNMATCHED` with `state <S> dropped at <place>`, `<S>` the first such state in the order of the palette and `<place>` its first change in byte order that does not hold, a state none of whose changes holds not named, and states conflict given when no state is dropped', /state <S> dropped at <place>/.test(section) && /some but not all of the changes/.test(section) && /first such state in the order of the palette/.test(section) && /in byte order/.test(section) && /none of whose changes the copy shows/.test(section) && /is given when no state is dropped/.test(section));
    check('UI-DSG-102 the text says a node the state inserts is compared as the expansion of an instance writes it, the marked text, the marked attribute values and the owned attributes never counting against the state, the records `data-ds-text`, `data-ds-attr` and `data-ds-slot` not required, and how the finding is cleared', /compared as the expansion of an instance writes it/.test(section) && /marked text, its marked attribute values and its owned attributes never count against the state/.test(section) && /`data-ds-text`, `data-ds-attr` and `data-ds-slot` are not required of the copy/.test(section) && /bring the copy to the nearest state or, if the dropped state is the one meant, to that place, or mark it as an instance by hand/.test(section));
  }

  finish('ui-web-embed convert candidates of a copy (the nodes a state inserts are compared as the expansion of an instance writes them, any other difference disqualifies the state, the dropped state of a copy no set matches and its rank before the conflict, the copies that converted before, the text the Designer reads)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
