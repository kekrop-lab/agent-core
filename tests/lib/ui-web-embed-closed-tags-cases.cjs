// tests/lib/ui-web-embed-closed-tags-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the root tag of a nested root that stands inside the
// fill of a closed slot (facts UI-WEB-448 to UI-WEB-452, UI-DSG-98, UI-DSG-99, with UI-WEB-412, UI-WEB-430 and the facts they edit, named in the
// label of each case): when the sample of an element X holds a nested instance whose slot is closed (`data-ds-closed-slot`) and a nested root
// whose element lists `ownedTags` stands in that fill, an instance of X writes its own tag at that node, within the list of the nested element,
// with no record; `refresh` keeps it, `check` finds no drift, a tag outside the list is `EMBED-TAG-REFUSED`, `convert` matches a copy that differs
// only there, and a nested root in an open fill stays no place of X. The fixture is a project of neutral elements (a heading that lists three tags,
// a plain element that lists none, a box with a slot, a card and a wrap that close the slot of a box around headings, a lid that leaves it open,
// a pair of states that differ only in the tag, a page); no Storybook, no browser. The command runs in process. Node core only.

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
const at = (n) => `${PAGE}:${n}`;

const CLOSED = ' data-ds-closed-slot="body"';
const SET = 'h1,h2,h3';
// A heading instance, and a plain-element instance (no list) in the same places.
const H = (tag = 'h2', text = 'Title', state = 'default', endTag = tag) => `<${tag} data-ds="DS-HEADING@1" class="heading" data-ds-state="${state}">${text}</${endTag}>`;
const P = (tag = 'h2') => `<${tag} data-ds="DS-PLAIN@1" class="plain" data-ds-state="default">Plain</${tag}>`;
// The box is the nested instance with the slot; the fill is the content of that slot.
const BOX = (fill, attr) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body"${attr}>${fill}</div></div>`;
const CARD_SAMPLE = (fill = `${H('h2')}<p>Body</p>`) => `<section data-ds="DS-CARD@1" class="card">${BOX(fill, CLOSED)}</section>\n`;
const card = (fill) => `<section data-ds="DS-CARD@1" class="card" data-ds-state="default">${BOX(fill, CLOSED)}</section>`;
const body = (...tags) => `${tags.map((t) => H(t)).join('')}<p>Body</p>`;
// A copy of the card: the same markup with no state on the card.
const copy = (fill) => `<section data-ds="DS-CARD@1" class="card">${BOX(fill, CLOSED)}</section>`;
const WRAP_SAMPLE = `<article data-ds="DS-WRAP@1" class="wrap">${BOX(`<div class="wrap__in">${H('h2')}<p>Body</p></div>`, CLOSED)}</article>\n`;
const wrap = (tag) => `<article data-ds="DS-WRAP@1" class="wrap" data-ds-state="default">${BOX(`<div class="wrap__in">${H(tag)}<p>Body</p></div>`, CLOSED)}</article>`;
const LID_SAMPLE = `<section data-ds="DS-LID@1" class="lid">${BOX(body('h2'), '')}</section>\n`;
const lid = (tag) => `<section data-ds="DS-LID@1" class="lid" data-ds-state="default">${BOX(body(tag), '')}</section>`;
const TWO_SAMPLE = (a, b) => `<section data-ds="DS-TWO@1" class="two">${BOX(`${H(a)}${H(b)}`, CLOSED)}</section>\n`;
const two = (a, b) => `<section data-ds="DS-TWO@1" class="two" data-ds-state="default">${BOX(`${H(a)}${H(b)}`, CLOSED)}</section>`;
const PLAINBOX_SAMPLE = `<section data-ds="DS-FLAT@1" class="flat">${BOX(`${P('h2')}<p>Body</p>`, CLOSED)}</section>\n`;
const flat = (tag) => `<section data-ds="DS-FLAT@1" class="flat" data-ds-state="default">${BOX(`${P(tag)}<p>Body</p>`, CLOSED)}</section>`;
// A heading that also records a text, a rule whose root is void or not, an implicit closure, a closed slot in a closed fill, and a shell with a slot of its own.
const T = (tag = 'h2', text = 'Title', state = 'default') => `<${tag} data-ds="DS-TITLED@1" class="titled" data-ds-state="${state}" data-ds-text="t">${text}</${tag}>`;
const NOTE_SAMPLE = `<section data-ds="DS-NOTE@1" class="note">${BOX(`${T('h2')}<p>Body</p>`, CLOSED)}</section>\n`;
const note = (tag, text) => `<section data-ds="DS-NOTE@1" class="note" data-ds-state="default">${BOX(`${T(tag, text)}<p>Body</p>`, CLOSED)}</section>`;
const R = (tag) => (tag === 'hr' ? '<hr data-ds="DS-RULE@1" class="rule" data-ds-state="default">' : `<${tag} data-ds="DS-RULE@1" class="rule" data-ds-state="default"></${tag}>`);
const FENCE_SAMPLE = `<section data-ds="DS-FENCE@1" class="fence">${BOX(R('hr'), CLOSED)}</section>\n`;
const fence = (tag) => `<section data-ds="DS-FENCE@1" class="fence" data-ds-state="default">${BOX(R(tag), CLOSED)}</section>`;
const INNER = (tag, attr) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body"${attr}>${H(tag)}</div></div>`;
const IMPLICIT_SAMPLE = `<section data-ds="DS-IMPLICIT@1" class="implicit">${BOX(INNER('h2', ''), CLOSED)}</section>\n`;
const implicit = (tag) => `<section data-ds="DS-IMPLICIT@1" class="implicit" data-ds-state="default">${BOX(INNER(tag, ''), CLOSED)}</section>`;
const NESTED_SAMPLE = `<section data-ds="DS-NESTED@1" class="nested">${BOX(INNER('h2', CLOSED), CLOSED)}</section>\n`;
const nested = (tag) => `<section data-ds="DS-NESTED@1" class="nested" data-ds-state="default">${BOX(INNER(tag, CLOSED), CLOSED)}</section>`;
const SHELL_SAMPLE = `<div data-ds="DS-SHELL@1" class="shell"><div class="shell__main" data-ds-slot="main">${BOX(H('h2'), CLOSED)}</div></div>\n`;
const shell = (inner) => `<div data-ds="DS-SHELL@1" class="shell" data-ds-state="default"><div class="shell__main" data-ds-slot="main">${inner}</div></div>`;
const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;

// dir -> [id, states, extra keys, sample by state]
function elements() {
  return new Map([
    ['heading', ['DS-HEADING', { default: '<h2 data-ds="DS-HEADING@1" class="heading">Title</h2>\n' }, { ownedTags: ['h1', 'h2', 'h3'] }]],
    ['plain', ['DS-PLAIN', { default: '<h2 data-ds="DS-PLAIN@1" class="plain">Plain</h2>\n' }, {}]],
    ['box', ['DS-BOX', { default: '<div data-ds="DS-BOX@1" class="box"><div class="box__body" data-ds-slot="body">Empty</div></div>\n' }, {}]],
    ['card', ['DS-CARD', { default: CARD_SAMPLE() }, {}]],
    ['wrap', ['DS-WRAP', { default: WRAP_SAMPLE }, {}]],
    ['lid', ['DS-LID', { default: LID_SAMPLE }, {}]],
    ['two', ['DS-TWO', { default: TWO_SAMPLE('h2', 'h3') }, {}]],
    ['flat', ['DS-FLAT', { default: PLAINBOX_SAMPLE }, {}]],
    ['titled', ['DS-TITLED', { default: '<h2 data-ds="DS-TITLED@1" class="titled" data-ds-text="t">Title</h2>\n' }, { ownedTags: ['h1', 'h2', 'h3'] }]],
    ['rule', ['DS-RULE', { default: '<hr data-ds="DS-RULE@1" class="rule">\n' }, { ownedTags: ['hr', 'div'] }]],
    ['note', ['DS-NOTE', { default: NOTE_SAMPLE }, {}]],
    ['fence', ['DS-FENCE', { default: FENCE_SAMPLE }, {}]],
    ['implicit', ['DS-IMPLICIT', { default: IMPLICIT_SAMPLE }, {}]],
    ['nested', ['DS-NESTED', { default: NESTED_SAMPLE }, {}]],
    ['shell', ['DS-SHELL', { default: SHELL_SAMPLE }, {}]],
    ['page', ['DS-PAGE', { default: PAGE_SAMPLE }, {}]],
  ]);
}

// `files` replaces or adds files by path; `keep` limits the fixture to those elements.
function project(files = {}, keep = null, replace = {}) {
  const root = tmp('ui-web-embed-closed-tags');
  for (const [dir, [id, samples, more]] of elements()) {
    if (keep !== null && !keep.includes(dir)) continue;
    const states = Object.keys(samples);
    put(root, `${DIR(dir)}/design/${dir}.json`, { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: SAMPLE(dir, name) })), events: [], textSlots: [], styles: [`${DIR(dir)}/design/${dir}.css`], ...more });
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    for (const name of states) put(root, SAMPLE(dir, name), samples[name]);
  }
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries({ ...replace, ...files })) put(root, rel, content);
  return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function exec(root, command) {
  try {
    const r = await embed.run(embed.parseArgs([command, '--root', root]));
    return { code: r.code, lines: r.lines };
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, lines: [e.message] };
    throw e;
  }
}
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
// Every run counts the instances in the samples of the fixture (a nested box in each composite and the heading or plain element in its fill) next to
// those of the page; `BASE` is that count and `n(content)` the instances that a page holds, nested ones included but the box, which no run counts.
let BASE = 0;
const n = (content) => content.split('data-ds-state="').length - 1 - (content.split('data-ds="DS-BOX@1"').length - 1);
const OK = (r, content) => `0 ui-web-embed: OK (${r} refreshed, ${n(content) + BASE - r} unchanged)`;
const CHECK_OK = (content) => `0 ui-web-embed: OK (${n(content) + BASE} checked, 0 unmarked)`;
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;

(async () => {
  BASE = Number(/\((\d+) checked/u.exec(sum(await exec(project(), 'check')))[1]);

  // ---- UI-WEB-448, UI-WEB-450: a tag of the list inside a closed fill stays as written, with no record --------------------------------------------
  {
    const content = page(card(body('h1')), card(body('h3')), card(body('h2')), wrap('h1'));
    const root = project({ [PAGE]: content });
    eq('UI-WEB-448 UI-WEB-450 UI-WEB-409 check finds no drift at a listed tag of a nested root inside a closed fill, at any depth of the fill', CHECK_OK(content), sum(await exec(root, 'check')));
    eq('UI-WEB-450 UI-WEB-155 refresh rewrites no byte of such an instance', OK(0, content), sum(await exec(root, 'refresh')));
    eq('UI-WEB-450 UI-WEB-413 the bytes are those written: no record of the tag appears', content, read(root, PAGE));
    eq('UI-WEB-450 a second refresh changes nothing', OK(0, content), sum(await exec(root, 'refresh')));

    // the rest of the instance is stale: the text of the sample is written back and the tag, the end tag as written included, is kept
    const stale = page(card(`${H('h1', 'Old', 'default', 'H1')}<p>Old</p>`), wrap('h3').replace('Title', 'Old'));
    const s = project({ [PAGE]: stale });
    eq('UI-WEB-450 UI-WEB-161 a stale instance is drift, the nested heading with it', `1 EMBED-DRIFT ${at(3)} DS-CARD default|EMBED-DRIFT ${at(3)} DS-HEADING default|EMBED-DRIFT ${at(4)} DS-HEADING default|EMBED-DRIFT ${at(4)} DS-WRAP default`, sum(await exec(s, 'check')));
    await exec(s, 'refresh');
    const fresh = page(card(`${H('h1', 'Title', 'default', 'H1')}<p>Body</p>`), wrap('h3'));
    eq('UI-WEB-448 UI-WEB-450 refresh keeps the tags and writes the rest from the sample', fresh, read(s, PAGE));
    eq('UI-WEB-450 the second refresh of that file changes nothing and check is clean', `${OK(0, fresh)}|${CHECK_OK(fresh)}`, `${sum(await exec(s, 'refresh'))}|${sum(await exec(s, 'check'))}`);

    // two nested roots of one element in one closed fill are chosen independently
    const both = page(two('h1', 'h3'), two('h3', 'h1'), two('h2', 'h3'));
    const independent = project({ [PAGE]: both });
    eq('UI-WEB-448 each nested root in a closed fill is a place of its own, told by its node', CHECK_OK(both), sum(await exec(independent, 'check')));
    eq('UI-WEB-448 UI-WEB-450 refresh keeps each of them', OK(0, both), sum(await exec(independent, 'refresh')));
  }

  // ---- UI-WEB-449: a tag outside the list is refused, and the instance is left untouched -----------------------------------------------------------
  {
    const content = page(card(body('h4')), card(body('h1')), wrap('h6'));
    const root = project({ [PAGE]: content });
    const lines = `EMBED-TAG-REFUSED ${at(3)} DS-HEADING default h4 ${SET}|EMBED-TAG-REFUSED ${at(5)} DS-HEADING default h6 ${SET}`;
    eq('UI-WEB-449 UI-WEB-408 check refuses a tag outside the list of the nested element, naming it and its list', `1 ${lines}`, sum(await exec(root, 'check')));
    const r = await exec(root, 'refresh');
    eq('UI-WEB-449 refresh refuses the same and fails', `1 ${lines}`, `${r.code} ${r.lines.filter((l) => l.startsWith('EMBED-TAG-REFUSED')).join('|')}`);
    eq('UI-WEB-449 the instances are left untouched, the listed one with them', content, read(root, PAGE));

    // an element that lists no tags: a tag that differs from the sample's is drift, as ever (UI-WEB-417)
    const outside = project({ [PAGE]: page(flat('h4')) });
    eq('UI-WEB-449 UI-WEB-417 a tag that differs at a nested root whose element lists no tags is drift, no refusal', `1 EMBED-DRIFT ${at(3)} DS-FLAT default|EMBED-DRIFT ${at(3)} DS-PLAIN default`, sum(await exec(outside, 'check')));
    await exec(outside, 'refresh');
    eq('UI-WEB-449 UI-WEB-417 and refresh writes the tag of the sample', page(flat('h2')), read(outside, PAGE));
  }

  // ---- UI-WEB-451: convert matches a copy that differs only at such a tag --------------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page(copy(body('h3')), copy(body('h1'))) });
    eq('UI-WEB-451 UI-WEB-414 a copy that differs from a state sample only at a listed tag in a closed fill is converted with no CONVERT-MARK line', `0 CONVERT-COPY ${at(3)} DS-CARD default|CONVERT-COPY ${at(4)} DS-CARD default|${SUMMARY(0, 2, 0, 0)}`, sum(await exec(root, 'convert')));
    const converted = page(card(body('h3')), card(body('h1')));
    eq('UI-WEB-451 UI-WEB-413 the converted instance keeps the tag as the copy has it and carries no record', converted, read(root, PAGE));
    eq('UI-WEB-451 UI-WEB-204 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(root, 'convert')));
    eq('UI-WEB-451 UI-WEB-409 the converted file is clean for check and refresh', `${CHECK_OK(converted)}|${OK(0, converted)}`, `${sum(await exec(root, 'check'))}|${sum(await exec(root, 'refresh'))}`);

    const wrapCopy = `<article data-ds="DS-WRAP@1" class="wrap">${BOX(`<div class="wrap__in">${H('h3')}<p>Body</p></div>`, CLOSED)}</article>`;
    const deep = project({ [PAGE]: page(wrapCopy) });
    eq('UI-WEB-451 UI-WEB-448 a nested root deeper in the closed fill is matched the same', `0 CONVERT-COPY ${at(3)} DS-WRAP default|${SUMMARY(0, 1, 0, 0)}`, sum(await exec(deep, 'convert')));
    eq('UI-WEB-451 UI-WEB-413 and the tag stays as the copy has it', page(wrap('h3')), read(deep, PAGE));

    const bad = project({ [PAGE]: page(copy(body('h4'))) });
    const u = await exec(bad, 'convert');
    check('UI-WEB-451 UI-WEB-205 a copy whose tag at such a node is outside the list is not matched, at the place root tag', u.lines.some((l) => l.startsWith('CONVERT-UNMATCHED') && l.includes('root tag')), sum(u));
    eq('UI-WEB-451 the unmatched copy is left as written', page(copy(body('h4'))), read(bad, PAGE));
    const other = project({ [PAGE]: page(copy(`${H('h3', 'Other')}<p>Body</p>`)) });
    check('UI-WEB-451 UI-WEB-434 a difference elsewhere in the fill than the tag keeps the copy unmatched', (await exec(other, 'convert')).lines.some((l) => l.startsWith('CONVERT-UNMATCHED')));
  }

  // ---- UI-WEB-452: an open fill is no place, the neutral form keeps a closed one as written, what was valid stays valid -----------------------------
  {
    // The heading in an open fill belongs to the box instance there, so the lid takes no choice of it: the heading is judged by its own element only.
    const same = page(lid('h2'), card(body('h2')), wrap('h2'));
    const root = project({ [PAGE]: same });
    eq('UI-WEB-452 UI-WEB-417 an instance that writes the tag of the sample, in an open fill or a closed one, is clean as before', CHECK_OK(same), sum(await exec(root, 'check')));
    eq('UI-WEB-452 and refresh rewrites no byte of it', OK(0, same), sum(await exec(root, 'refresh')));
    const open = page(lid('h4'));
    const refused = project({ [PAGE]: open });
    eq('UI-WEB-452 UI-WEB-190 a tag outside the list in an open fill is judged by the nested element alone, as before', `1 EMBED-TAG-REFUSED ${at(3)} DS-HEADING default h4 ${SET}`, sum(await exec(refused, 'check')));

    // two states of one element that differ only in the tag of a nested root inside a closed fill stay distinct (the neutral form keeps it)
    const states = project({}, null, { [SAMPLE('card', 'big')]: CARD_SAMPLE(`${H('h3')}<p>Body</p>`) });
    put(states, `${DIR('card')}/design/card.json`, { level: 'base', id: 'DS-CARD', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: SAMPLE('card') }, { name: 'big', sample: SAMPLE('card', 'big') }], events: [], textSlots: [], styles: [`${DIR('card')}/design/card.css`] });
    const d = await exec(states, 'check');
    eq('UI-WEB-452 UI-DSG-99 two states that differ only in the tag of a nested root inside a closed fill are not EMBED-STATE-INDISTINCT: check is clean', `0 ui-web-embed: OK (${BASE + 2} checked, 0 unmarked)`, sum(d));
  }

  // ---- UI-WEB-448, UI-WEB-450, UI-WEB-431: the marks on a node whose tag was changed stay with it, and the rules of the place at every depth -------------
  {
    const kept = page(note('h3', 'Mine'));
    const root = project({ [PAGE]: kept });
    eq('UI-WEB-448 UI-WEB-431 a text recorded on a nested root with another listed tag is kept: no drift', CHECK_OK(kept), sum(await exec(root, 'check')));
    eq('UI-WEB-450 UI-WEB-432 and refresh keeps both the tag and the text of the instance', `${OK(0, kept)}|${kept}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);

    // UI-WEB-449, UI-WEB-421: void against non-void at such a node (the other way round cannot be written: a sample that holds a non-void root of a void element is refused itself)
    const same = page(fence('hr'));
    eq('UI-WEB-448 UI-WEB-421 a void tag where the sample is void is clean', CHECK_OK(same), sum(await exec(project({ [PAGE]: same }), 'check')));
    const flip = page(fence('div'));
    const voided = project({ [PAGE]: flip });
    eq('UI-WEB-449 UI-WEB-421 a listed tag that is not void where the sample is void is refused', `1 EMBED-TAG-REFUSED ${at(3)} DS-RULE default div hr,div`, sum(await exec(voided, 'check')));
    eq('UI-WEB-449 and the instance is left untouched', flip, read(voided, PAGE));
    // UI-WEB-437, UI-WEB-430: a fill closed implicitly, and a closed slot inside a closed fill
    for (const [label, make] of [['closed implicitly', implicit], ['a closed slot in a closed fill', nested]]) {
      const c = page(make('h1'), make('h3'));
      const r = project({ [PAGE]: c });
      eq(`UI-WEB-448 UI-WEB-437 a listed tag in a fill that is ${label} is clean`, `0 ui-web-embed: OK (${BASE + 6} checked, 0 unmarked)`, sum(await exec(r, 'check')));
      eq(`UI-WEB-450 refresh keeps it in a fill that is ${label}`, `0 ui-web-embed: OK (0 refreshed, ${BASE + 6} unchanged)|${c}`, `${sum(await exec(r, 'refresh'))}|${read(r, PAGE)}`);
      const bad = project({ [PAGE]: page(make('h4')) });
      eq(`UI-WEB-449 a tag outside the list in a fill that is ${label} is refused`, `1 EMBED-TAG-REFUSED ${at(3)} DS-HEADING default h4 ${SET}`, sum(await exec(bad, 'check')));
    }

    // a node that the instance does not hold: the content of a slot that the instance fills replaces the default of the sample, so no place is left there
    const filled = page(shell(BOX(`${H('h3')}<p>Mine</p>`, '')));
    const f = project({ [PAGE]: filled });
    eq('UI-WEB-448 UI-WEB-399 a nested root in the default content of a slot the instance fills is no place: the fill is the instance own', `0 ui-web-embed: OK (${BASE + 3} checked, 0 unmarked)`, sum(await exec(f, 'check')));
    eq('UI-WEB-448 and refresh keeps that fill as written', `0 ui-web-embed: OK (0 refreshed, ${BASE + 3} unchanged)|${filled}`, `${sum(await exec(f, 'refresh'))}|${read(f, PAGE)}`);

    // an instance that holds another element where the sample has the heading writes the sample there (no choice is paired)
    const stale = project({ [PAGE]: page(card(`${P('h3')}<p>Body</p>`)) });
    await exec(stale, 'refresh');
    eq('UI-WEB-448 UI-WEB-436 an instance with another element at the node gets the sample there: the tag of the sample', page(card(body('h2'))), read(stale, PAGE));
  }

  finish();
})();
