// tests/lib/ui-web-embed-template-slot-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the template slot (Task #1362; facts UI-WEB-511 to
// UI-WEB-524, UI-DSG-119 to UI-DSG-123, and the facts they edit, named in the label of each case: UI-WEB-175, UI-WEB-177, UI-WEB-485 to UI-WEB-498, UI-WEB-499):
// an empty `<template data-ds-slot="<name>"></template>` in the sample of an element is a node slot whose default content is nothing. An instance fills it with
// one element of its own that stands in its place, or leaves it empty, and the expansion writes the template into no instance and removes an unfilled one with
// the whitespace before it; `refresh` keeps the fill, `check` accepts it, `convert` matches a copy with one element there or none, and the neutral form keeps
// the template. The place is outside every fill, inside an own fill and inside a closed fill. The fixture is a project of neutral elements (a panel that
// closes the slot of the box it embeds, a card with a slot on its own markup, a grid and a row that pass a slot, a tip, a page); no Storybook, no browser.
// The command runs in process. Node core only.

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

const BOX = '<div data-ds="DS-BOX@1" class="box"><div class="box__body" data-ds-slot="body">Empty</div></div>\n';
const TIP = '<a data-ds="DS-TIP@1" class="tip">Tip</a>\n';
const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';
const TPL = '<template data-ds-slot="extra"></template>';
const tipInst = (text) => `<a data-ds="DS-TIP@1" class="tip" data-ds-state="default">${text}</a>`;
const onPage = (inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  ${inner}\n</main>\n`;

// The panel closes the slot of the box it embeds; its closed fill ends with a template slot (the sample), and an instance of it holds `fill` there.
const closedBox = (inner) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">${inner}</div></div>`;
const LEAD = '<p class="panel__lead">Lead</p>';
const panelSample = (inner = `${LEAD}\n    ${TPL}\n  `, root = 'panel') => `<section data-ds="DS-PANEL@1" class="${root}">\n  ${closedBox(inner)}\n</section>\n`;
const panelInst = (inner, state = 'default', root = 'panel') => `<section data-ds="DS-PANEL@1" class="${root}" data-ds-state="${state}">\n  ${closedBox(inner)}\n</section>`;
// The closed fill of an instance with nothing at the point, and with one element there, as the expansion writes them.
const NOTHING = `${LEAD}\n  `;
const filledOf = (fill) => `${LEAD}\n    ${fill}\n  `;
const EM = '<em class="more" data-ds-slot="extra">E</em>';
const panelCopy = (inner) => `<section data-ds="DS-PANEL@1" class="panel">\n  <div data-ds="DS-BOX@1" class="box"><div class="box__body">${inner}</div></div>\n</section>`;

// The card has a template slot on its own markup, outside every fill, and a text mark; a second slot `body` of the content kind.
const CARD = '<article data-ds="DS-CARD@1" class="card">\n  <h3 class="card__title" data-ds-text="title">Title</h3>\n  <div class="card__body" data-ds-slot="body">Body</div>\n  <template data-ds-slot="extra"></template>\n</article>\n';
const cardInst = (tail, body = '<div class="card__body">Body</div>') => `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  <h3 class="card__title">Title</h3>\n  ${body}${tail}\n</article>`;
const CHIP = '<span data-ds="DS-CHIP@1" class="chip" data-ds-slot="extra">c</span>\n';
const cardCopy = (tail) => `<article data-ds="DS-CARD@1" class="card">\n  <h3 class="card__title">Title</h3>\n  <div class="card__body">Body</div>${tail}\n</article>`;

function passport(id, dir, states, extra = {}) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`], ...extra };
}

// `elements` maps a directory name to {id, samples} for the elements under test; the box, the tip and the page always exist.
function project(elements, files = {}) {
  const root = tmp('ui-web-embed-template-slot');
  const all = {
    box: { id: 'DS-BOX', samples: { default: BOX } },
    tip: { id: 'DS-TIP', samples: { default: TIP } },
    page: { id: 'DS-PAGE', samples: { default: PAGE_SAMPLE } },
    ...elements,
  };
  for (const [name, el] of Object.entries(all)) {
    put(root, `${DIR(name)}/design/${name}.json`, passport(el.id, DIR(name), Object.keys(el.samples), el.extra || {}));
    put(root, `${DIR(name)}/design/${name}.css`, `.${name} { }\n`);
    for (const [state, text] of Object.entries(el.samples)) put(root, SAMPLE(name, state), text);
  }
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(files)) put(root, rel, content);
  return root;
}
const panel = (samples, extra) => ({ panel: { id: 'DS-PANEL', samples, extra } });
const card = (samples) => ({ card: { id: 'DS-CARD', samples } });
const chip = { chip: { id: 'DS-CHIP', samples: { default: CHIP } } };

// What `convert` writes for the fill of a template slot is `data-ds-fill` (UI-WEB-531): the expectation of a converted instance names the fill by it, whatever form
// the helpers of the fixture write for the instances that the cases read as input (the v2.60.0 form, still read: UI-WEB-527).
const wrote = (t) => t.replace(/ data-ds-slot="(extra|a|b|s\d+)"/g, ' data-ds-fill="$1"');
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
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
const OK = (checked, unmarked = 0) => `0 ui-web-embed: OK (${checked} checked, ${unmarked} unmarked)`;
const REFRESHED = (n, u) => `0 ui-web-embed: OK (${n} refreshed, ${u} unchanged)`;
const DRIFT = (line, id = 'DS-PANEL') => `1 EMBED-DRIFT ${PAGE}:${line} ${id} default`;
const IND = (second, el = 'panel', id = 'DS-PANEL') => `1 EMBED-STATE-INDISTINCT ${SAMPLE(el, second)}:1 ${id} default ${second}`;
const copies = (r) => r.lines.filter((l) => l.startsWith('CONVERT-COPY')).map((l) => l.split(' ').slice(2).join(' ')).join('|');
const unmatched = (r) => r.lines.filter((l) => l.startsWith('CONVERT-UNMATCHED'));
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const summaryOf = (r) => r.lines.filter((l) => l.startsWith('ui-web-embed: convert')).join('|');

(async () => {
  const SAMPLE_DEFAULT = panelSample();

  // ---- UI-WEB-511, UI-WEB-514, UI-WEB-515: a template slot at the end of a closed fill ------------------------------------------------------------------
  {
    // An instance that fills nothing at the point: the template is written into no instance, and check finds no drift (UI-WEB-515).
    const none = onPage(panelInst(NOTHING));
    const rootNone = project(panel({ default: SAMPLE_DEFAULT }), { [PAGE]: none });
    eq('UI-WEB-515 UI-WEB-161 check reports nothing for an instance that holds nothing at the template slot', OK(2), sum(await exec(rootNone, 'check')));
    eq('UI-WEB-514 UI-WEB-155 refresh writes nothing at the point and changes nothing', `${REFRESHED(0, 2)}|${none}`, `${sum(await exec(rootNone, 'refresh'))}|${read(rootNone, PAGE)}`);
    check('UI-WEB-514 the template is written into no instance', !read(rootNone, PAGE).includes('<template'));

    // An instance written before the sample marked the point holds nothing at it and is no drift (UI-WEB-515).
    const before = project(panel({ default: panelSample(`${LEAD}\n  `) }), { [PAGE]: none });
    const marked = project(panel({ default: SAMPLE_DEFAULT }), { [PAGE]: none });
    eq('UI-WEB-515 UI-WEB-498 an instance written before the sample marked the point is no drift, and the same text is clean after the mark', `${OK(2)}|${OK(2)}`, `${sum(await exec(before, 'check'))}|${sum(await exec(marked, 'check'))}`);

    // An instance that fills the point: the element stands where the template stands, byte for byte.
    const written = onPage(panelInst(filledOf(EM)));
    const root = project(panel({ default: SAMPLE_DEFAULT }), { [PAGE]: written });
    eq('UI-WEB-513 UI-WEB-515 check accepts the one element that carries the name at the template', OK(2), sum(await exec(root, 'check')));
    eq('UI-WEB-513 UI-WEB-515 UI-WEB-155 refresh keeps the fill byte for byte, and a second refresh changes nothing', `${REFRESHED(0, 2)}|${written}|${REFRESHED(0, 2)}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}|${sum(await exec(root, 'refresh'))}`);
    check('UI-WEB-514 the template is written into no instance that fills it', !read(root, PAGE).includes('<template'));

    // A stale instance is rewritten around the point: the fill is kept, the unfilled point is removed with the whitespace before it (UI-WEB-514).
    const stale = onPage(panelInst(`${LEAD.replace('Lead', 'STALE')}\n    ${EM}\n  `));
    const rootStale = project(panel({ default: SAMPLE_DEFAULT }), { [PAGE]: stale });
    eq('UI-WEB-514 UI-WEB-161 a difference outside the fill is drift', DRIFT(3), sum(await exec(rootStale, 'check')));
    eq('UI-WEB-514 UI-WEB-515 refresh writes the closed fill from the sample around the template and puts the fill back where the template stands', `${REFRESHED(1, 1)}|${written}`, `${sum(await exec(rootStale, 'refresh'))}|${read(rootStale, PAGE)}`);
    const staleNone = project(panel({ default: SAMPLE_DEFAULT }), { [PAGE]: onPage(panelInst(`${LEAD.replace('Lead', 'STALE')}\n  `)) });
    eq('UI-WEB-514 refresh removes the unfilled template with the whitespace before it: the sample text before it, the text after it kept', `${REFRESHED(1, 1)}|${none}`, `${sum(await exec(staleNone, 'refresh'))}|${read(staleNone, PAGE)}`);

    // The element of the fill may be anything: an instance of another element, a copy, plain markup (UI-WEB-513, UI-WEB-486).
    const tip = onPage(panelInst(filledOf(`<a data-ds="DS-TIP@1" class="tip" data-ds-state="default" data-ds-slot="extra">Old</a>`)));
    const rootTip = project(panel({ default: SAMPLE_DEFAULT }), { [PAGE]: tip });
    const found = sum(await exec(rootTip, 'check'));
    eq('UI-WEB-513 UI-WEB-190 UI-WEB-179 check judges the instance of the tip that fills the point on its own, the record on it no drift of its own', `1 EMBED-DRIFT ${PAGE}:5 DS-TIP default`, found);
    eq('UI-WEB-513 UI-WEB-486 refresh keeps the instance of the tip at the point with its record, and a second run changes nothing', `${tip.replace('>Old<', '>Tip<')}|${REFRESHED(0, 3)}`, `${(await exec(rootTip, 'refresh'), read(rootTip, PAGE))}|${sum(await exec(rootTip, 'refresh'))}`);

    // An element at the point that lost the record fills nothing: drift, and refresh writes the expansion, which holds nothing there (UI-WEB-514).
    const lost = onPage(panelInst(filledOf('<em class="more">E</em>')));
    const rootLost = project(panel({ default: SAMPLE_DEFAULT }), { [PAGE]: lost });
    eq('UI-WEB-514 UI-WEB-161 an element at the point that lost the attribute is drift', DRIFT(3), sum(await exec(rootLost, 'check')));
    eq('UI-WEB-514 UI-WEB-339 refresh writes the expansion over it, which holds nothing at the place', `${REFRESHED(1, 1)}|${none}`, `${sum(await exec(rootLost, 'refresh'))}|${read(rootLost, PAGE)}`);
  }

  // ---- UI-WEB-511, UI-WEB-513 to UI-WEB-516: a template slot on the own markup, outside every fill ----------------------------------------------------
  {
    const root0 = (instText) => project({ ...card({ default: CARD }), ...chip }, { [PAGE]: onPage(instText) });
    const none = onPage(cardInst(''));
    const rootNone = root0(cardInst(''));
    eq('UI-WEB-511 UI-WEB-515 an instance that holds nothing at a template slot of the own markup is no drift', OK(1), sum(await exec(rootNone, 'check')));
    eq('UI-WEB-514 refresh writes nothing at the place and removes the template with the whitespace before it, the text after it kept', `${REFRESHED(0, 1)}|${none}`, `${sum(await exec(rootNone, 'refresh'))}|${read(rootNone, PAGE)}`);
    const stale = root0(`<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  <h3 class="card__title">STALE</h3>\n  <div class="card__body">Body</div>\n</article>`);
    eq('UI-WEB-514 UI-WEB-177 the unfilled template is removed in the rewrite too: the text of the sample around it, no template, no record', `${DRIFT(3, 'DS-CARD')}|${REFRESHED(1, 0)}|${none}`, `${sum(await exec(stale, 'check'))}|${sum(await exec(stale, 'refresh'))}|${read(stale, PAGE)}`);

    const filled = cardInst('\n  <em class="more" data-ds-slot="extra">E</em>');
    const rootFilled = root0(filled);
    eq('UI-WEB-513 UI-WEB-515 check accepts the one element that carries the name where the template stands', OK(1), sum(await exec(rootFilled, 'check')));
    eq('UI-WEB-515 UI-WEB-155 refresh keeps the element byte for byte and a second run changes nothing', `${REFRESHED(0, 1)}|${onPage(filled)}|${REFRESHED(0, 1)}`, `${sum(await exec(rootFilled, 'refresh'))}|${read(rootFilled, PAGE)}|${sum(await exec(rootFilled, 'refresh'))}`);
    const stale2 = root0(filled.replace('>Title<', '>STALE<'));
    eq('UI-WEB-514 refresh writes the rest from the sample and puts the element back in place of the template', `${REFRESHED(1, 0)}|${onPage(filled)}`, `${sum(await exec(stale2, 'refresh'))}|${read(stale2, PAGE)}`);

    // The content slot of the card is filled besides: the rules of the content slots are unchanged (UI-WEB-524).
    const both = cardInst('\n  <em class="more" data-ds-slot="extra">E</em>', '<div class="card__body" data-ds-slot="body">Mine <b>b</b></div>');
    const rootBoth = root0(both);
    eq('UI-WEB-524 UI-WEB-175 a content slot filled beside a template slot: both fills are kept, no collision', `${OK(1)}|${REFRESHED(0, 1)}|${onPage(both)}`, `${sum(await exec(rootBoth, 'check'))}|${sum(await exec(rootBoth, 'refresh'))}|${read(rootBoth, PAGE)}`);

    // A fill that lost its record: drift; refresh writes nothing there (UI-WEB-514).
    const lost = root0(cardInst('\n  <em class="more">E</em>'));
    eq('UI-WEB-514 UI-WEB-161 an element at the place that lost the attribute is drift, and refresh removes it', `${DRIFT(3, 'DS-CARD')}|${REFRESHED(1, 0)}|${none}`, `${sum(await exec(lost, 'check'))}|${sum(await exec(lost, 'refresh'))}|${read(lost, PAGE)}`);

    // UI-WEB-516: the same name twice, a name the sample does not mark, a fill that marks the name itself.
    const twice = cardInst('\n  <em class="more" data-ds-slot="extra">E</em>\n  <em class="more" data-ds-slot="extra">F</em>');
    const rootTwice = root0(twice);
    eq('UI-WEB-516 UI-WEB-189 the name on two elements is EMBED-NO-SLOT, and the instance is left untouched', `1 EMBED-NO-SLOT ${PAGE}:3 DS-CARD default extra|${onPage(twice)}`, `${sum(await exec(rootTwice, 'check'))}|${(await exec(rootTwice, 'refresh'), read(rootTwice, PAGE))}`);
    const unknown = cardInst('\n  <em class="more" data-ds-slot="other">E</em>');
    const rootUnknown = root0(unknown);
    eq('UI-WEB-516 UI-WEB-335 a name that the sample marks as no slot is EMBED-NO-SLOT', `1 EMBED-NO-SLOT ${PAGE}:3 DS-CARD default other`, sum(await exec(rootUnknown, 'check')));
    const chipFill = cardInst('\n  <span data-ds="DS-CHIP@1" class="chip" data-ds-state="default" data-ds-slot="extra">c</span>');
    eq('UI-WEB-516 UI-WEB-491 a fill that is an instance of an element that marks the name as a slot itself would carry one attribute for two slots: EMBED-NO-SLOT', `1 EMBED-NO-SLOT ${PAGE}:3 DS-CARD default extra`, sum(await exec(root0(chipFill), 'check')));
  }

  // ---- UI-WEB-517, UI-WEB-518: convert, at the end of a closed fill ----------------------------------------------------------------------------------
  {
    const run = async (inner, files = {}) => {
      const root = project(panel({ default: SAMPLE_DEFAULT }), { [PAGE]: onPage(panelCopy(inner)), ...files });
      const before = read(root, SAMPLE('panel'));
      const out = await exec(root, 'convert');
      return { root, out, before };
    };
    // (c) one extra element at the point.
    const one = await run(filledOf('<em class="more">E</em>'));
    check('UI-WEB-517 UI-WEB-194 UI-WEB-418 a copy that holds one extra element at the template slot matches the state', unmatched(one.out).length === 0 && /DS-PANEL default/.test(copies(one.out)), JSON.stringify(one.out.lines));
    eq('UI-WEB-518 UI-WEB-202 UI-WEB-203 convert writes the element as the fill: the record on it after its last attribute, no other byte changes', wrote(`${onPage(panelInst(filledOf(EM)))}|${SUMMARY(0, 2, 0, 0)}`), `${read(one.root, PAGE)}|${summaryOf(one.out)}`);
    eq('UI-WEB-517 UI-WEB-488 convert writes no template slot into a sample', one.before, read(one.root, SAMPLE('panel')));
    eq('UI-WEB-518 UI-WEB-204 the instance passes check and check --release, refresh writes nothing, and a second convert changes nothing', `${OK(2)}|${OK(2)}|${REFRESHED(0, 2)}|0 ${SUMMARY(0, 0, 0, 0)}`, `${sum(await exec(one.root, 'check'))}|${sum(await exec(one.root, 'check', '--release'))}|${sum(await exec(one.root, 'refresh'))}|${sum(await exec(one.root, 'convert'))}`);
    // (d) nothing at the point.
    const zero = await run(NOTHING);
    check('UI-WEB-517 UI-WEB-514 a copy that holds nothing at the template slot matches the state', unmatched(zero.out).length === 0 && /DS-PANEL default/.test(copies(zero.out)), JSON.stringify(zero.out.lines));
    eq('UI-WEB-518 UI-WEB-204 a copy with nothing there is recorded as nothing, and no other byte changes', onPage(panelInst(NOTHING)), read(zero.root, PAGE));
    eq('UI-WEB-518 the instance with nothing there passes check --release, and a second convert changes nothing', `${OK(2)}|0 ${SUMMARY(0, 0, 0, 0)}`, `${sum(await exec(zero.root, 'check', '--release'))}|${sum(await exec(zero.root, 'convert'))}`);
    // (e) two elements, text only.
    for (const [what, inner, place, line] of [
      ['two elements', filledOf('<em class="more">E</em><b>F</b>'), 'element b', 5],
      ['text only', filledOf('just text'), 'text', 4],
    ]) {
      const bad = await run(inner);
      const found = unmatched(bad.out);
      check(`UI-WEB-517 UI-WEB-205 a copy that holds ${what} at the template slot does not match, and the first difference is the place ${place}`, found.length === 1 && found[0].endsWith(`default first differs at line ${line}: ${place}`), JSON.stringify(bad.out.lines));
      // The copy of the box inside it is converted first and stands (UI-WEB-197); the panel stays a copy, and no sample gets a mark.
      check(`UI-WEB-517 UI-WEB-198 UI-WEB-200 ${what}: no mark is inferred, the panel stays a copy with no record, and the sample stays as it was`, read(bad.root, PAGE).includes('<section data-ds="DS-PANEL@1" class="panel">') && !read(bad.root, PAGE).includes('data-ds-slot="extra"') && read(bad.root, SAMPLE('panel')) === bad.before, JSON.stringify(bad.out.lines));
    }
  }

  // ---- UI-WEB-517, UI-WEB-518: convert, on the own markup --------------------------------------------------------------------------------------------
  {
    const run = async (tail) => {
      const root = project({ ...card({ default: CARD }) }, { [PAGE]: onPage(cardCopy(tail)) });
      const before = read(root, SAMPLE('card'));
      const out = await exec(root, 'convert');
      return { root, out, before };
    };
    const one = await run('\n  <em class="more">E</em>');
    check('UI-WEB-517 UI-WEB-488 a copy that holds one element where the template stands matches, whatever its tag', unmatched(one.out).length === 0 && /DS-CARD default/.test(copies(one.out)), JSON.stringify(one.out.lines));
    eq('UI-WEB-518 UI-WEB-202 convert writes the record on the element, and no other byte changes', wrote(`${onPage(cardInst('\n  <em class="more" data-ds-slot="extra">E</em>'))}|${SUMMARY(0, 1, 0, 0)}`), `${read(one.root, PAGE)}|${summaryOf(one.out)}`);
    eq('UI-WEB-518 UI-WEB-204 the instance passes check --release, and a second convert changes nothing', `${OK(1)}|0 ${SUMMARY(0, 0, 0, 0)}`, `${sum(await exec(one.root, 'check', '--release'))}|${sum(await exec(one.root, 'convert'))}`);
    eq('UI-WEB-517 UI-WEB-198 convert writes no mark into the sample', one.before, read(one.root, SAMPLE('card')));
    const zero = await run('');
    eq('UI-WEB-518 UI-WEB-204 a copy that holds nothing there is recorded as nothing', `${onPage(cardInst(''))}|${SUMMARY(0, 1, 0, 0)}`, `${read(zero.root, PAGE)}|${summaryOf(zero.out)}`);
    // An element that is itself a copy of another element is converted first and stands in the fill (UI-WEB-197, UI-WEB-518).
    const nested = await run('\n  <a data-ds="DS-TIP@1" class="tip">Tip</a>');
    eq('UI-WEB-518 UI-WEB-197 a copy of the tip at the place is converted first, and the record stands on the instance at the place of UI-WEB-178', wrote(`${onPage(cardInst(`\n  ${tipInst('Tip').replace('data-ds-state="default"', 'data-ds-state="default" data-ds-slot="extra"')}`))}|${SUMMARY(0, 2, 0, 0)}`), `${read(nested.root, PAGE)}|${summaryOf(nested.out)}`);
    eq('UI-WEB-518 UI-WEB-193 the converted tree is clean', OK(2), sum(await exec(nested.root, 'check', '--release')));
    for (const [what, tail, place] of [
      ['two elements', '\n  <em class="more">E</em>\n  <b>F</b>', 'element b'],
      ['text only', '\n  just text', 'text'],
    ]) {
      const bad = await run(tail);
      const found = unmatched(bad.out);
      check(`UI-WEB-517 UI-WEB-205 a copy that holds ${what} at the template slot is unmatched, at the place ${place}`, found.length === 1 && found[0].endsWith(`: ${place}`), JSON.stringify(bad.out.lines));
      check(`UI-WEB-517 UI-WEB-198 UI-WEB-200 ${what}: the copy and the sample stay as they were`, read(bad.root, PAGE) === onPage(cardCopy(tail)) && read(bad.root, SAMPLE('card')) === bad.before, JSON.stringify(bad.out.lines));
    }
  }

  // ---- UI-WEB-520: the neutral form keeps the template ------------------------------------------------------------------------------------------------
  {
    const noTpl = CARD.replace('  <template data-ds-slot="extra"></template>\n', '');
    for (const [what, other] of [
      ['the presence of the template slot', noTpl],
      ['the name of the template slot', CARD.replace('"extra"', '"more"')],
      ['the place of the template slot', CARD.replace('  <template data-ds-slot="extra"></template>\n', '').replace('  <h3', '  <template data-ds-slot="extra"></template>\n  <h3')],
    ]) {
      eq(`UI-WEB-520 UI-WEB-400 two states that differ only by ${what} are distinct: no EMBED-STATE-INDISTINCT`, OK(0), sum(await exec(project(card({ default: CARD, alt: other })), 'check')));
    }
    eq('UI-WEB-520 UI-WEB-390 the same two states with a different title, which no instance can tell by what it owns, are EMBED-STATE-INDISTINCT: the check is live', IND('alt', 'card', 'DS-CARD'), sum(await exec(project(card({ default: CARD, alt: CARD.replace('>Title<', '>Other<') })), 'check')));
    const closedNoTpl = panelSample(`${LEAD}\n  `);
    eq('UI-WEB-520 UI-WEB-433 two states of a panel that differ only by a template slot inside the closed fill are distinct', OK(2), sum(await exec(project(panel({ default: SAMPLE_DEFAULT, alt: closedNoTpl })), 'check')));
  }

  // ---- UI-WEB-512, UI-WEB-519: inside an own fill and inside a closed fill, paired by node ------------------------------------------------------------
  {
    const GRID = '<div data-ds="DS-GRID@1" class="grid" data-ds-slot="slot-1"></div>\n';
    const CLUSTER = '<div data-ds="DS-CLUSTER@1" class="cluster" data-ds-slot="slot-1"></div>\n';
    const elements = (rowSamples) => ({ grid: { id: 'DS-GRID', samples: { default: GRID } }, cluster: { id: 'DS-CLUSTER', samples: { default: CLUSTER } }, row: { id: 'DS-ROW', samples: rowSamples } });
    const KEEP = '<em class="keep">k</em>';
    const ex = (name, text = 'E', tag = 'em') => `<${tag} class="more" data-ds-slot="${name}">${text}</${tag}>`;
    const gridS = (inner, closed) => `<div data-ds="DS-GRID@1" class="grid" data-ds-state="default" data-ds-slot="slot-1"${closed ? ' data-ds-closed-slot="slot-1"' : ''}>${inner}</div>`;
    const clusterS = (inner) => `<div data-ds="DS-CLUSTER@1" class="cluster" data-ds-state="default" data-ds-slot="slot-1">${inner}</div>`;
    // The three kinds of fill that hold a template slot, as the sample writes them (`sample`) and an instance holds them (`inst(y)`): `y` is what stands at the point.
    const SHAPES = {
      'an own fill (a slot name recorded on two nodes)': { sample: (t) => gridS(`${KEEP}\n    ${t}\n  `, false) + gridS(KEEP, false), inst: (y) => gridS(`${KEEP}${y}\n  `, false) + gridS(KEEP, false) },
      'a fill closed explicitly': { sample: (t) => gridS(`${KEEP}\n    ${t}\n  `, true), inst: (y) => gridS(`${KEEP}${y}\n  `, true) },
      'a fill closed implicitly (a slot inside a closed fill)': { sample: (t) => gridS(clusterS(`${KEEP}\n    ${t}\n  `), true), inst: (y) => gridS(clusterS(`${KEEP}${y}\n  `), true) },
    };
    const rowSample = (inner) => `<div data-ds="DS-ROW@1" class="row">\n  ${inner}\n</div>\n`;
    const rowInst = (inner) => `<div data-ds="DS-ROW@1" class="row" data-ds-state="default">\n  ${inner}\n</div>`;
    const rowCopy = (inner) => `<div data-ds="DS-ROW@1" class="row">\n  ${inner}\n</div>`;
    const gridCopy = (inner) => `<div data-ds="DS-GRID@1" class="grid">${inner}</div>`;
    const clusterCopy = (inner) => `<div data-ds="DS-CLUSTER@1" class="cluster">${inner}</div>`;
    const copyShapes = {
      'an own fill (a slot name recorded on two nodes)': (y) => gridCopy(`${KEEP}${y}\n  `) + gridCopy(KEEP),
      'a fill closed explicitly': (y) => gridCopy(`${KEEP}${y}\n  `),
      'a fill closed implicitly (a slot inside a closed fill)': (y) => gridCopy(clusterCopy(`${KEEP}${y}\n  `)),
    };
    for (const [kind, shape] of Object.entries(SHAPES)) {
      const mk = (text) => project(elements({ default: rowSample(shape.sample(TPL)) }), { [PAGE]: onPage(text) });
      const none = rowInst(shape.inst(''));
      const rootNone = mk(none);
      const checkedNone = sum(await exec(rootNone, 'check'));
      check(`UI-WEB-512 UI-WEB-515 ${kind}: an instance that holds nothing at the template slot is no drift`, /^0 ui-web-embed: OK/.test(checkedNone), checkedNone);
      eq(`UI-WEB-514 UI-WEB-519 ${kind}: refresh writes nothing at the point and no template, and changes nothing`, `${onPage(none)}`, (await exec(rootNone, 'refresh'), read(rootNone, PAGE)));
      const filled = rowInst(shape.inst(`\n    ${ex('extra')}`));
      const rootFilled = mk(filled);
      eq(`UI-WEB-519 UI-WEB-513 ${kind}: check accepts the element that carries the name at the place of the template`, checkedNone, sum(await exec(rootFilled, 'check')));
      eq(`UI-WEB-519 UI-WEB-155 ${kind}: refresh keeps it byte for byte, a second run changes nothing`, `${onPage(filled)}|0 ui-web-embed: OK (0 refreshed, ${(checkedNone.match(/\((\d+) checked/) || [0, 0])[1]} unchanged)`, `${(await exec(rootFilled, 'refresh'), read(rootFilled, PAGE))}|${sum(await exec(rootFilled, 'refresh'))}`);
      // A stale rest of the fill is rewritten around the fill (UI-WEB-519), and the template is written nowhere.
      const stale = mk(filled.replace('class="row"', 'class="row"').replace(KEEP, '<em class="keep">STALE</em>'));
      const staleCheck = sum(await exec(stale, 'check'));
      eq(`UI-WEB-519 UI-WEB-161 ${kind}: a difference in the fill outside the element is drift`, `1 EMBED-DRIFT ${PAGE}:3 DS-ROW default`, staleCheck);
      await exec(stale, 'refresh');
      eq(`UI-WEB-519 UI-WEB-514 ${kind}: refresh writes the rest of the fill from the sample and puts the element back`, onPage(filled), read(stale, PAGE));
      // The pairing is by node: an element at another position, or with another name, is no fill and is dropped (UI-WEB-519, UI-WEB-436).
      for (const [what, y] of [
        ['another name at the node', `\n    ${ex('other')}`],
        ['no record at the node', '\n    <em class="more">E</em>'],
        ['the element at another position among its siblings', `\n    <b>b</b>${ex('extra')}`],
      ]) {
        const wrong = mk(rowInst(shape.inst(y)));
        const found = sum(await exec(wrong, 'check'));
        check(`UI-WEB-519 UI-WEB-436 ${kind}: ${what} fills nothing and is drift or a finding of the instance`, /^1 EMBED-/.test(found), found);
        await exec(wrong, 'refresh');
        if (what !== 'another name at the node') eq(`UI-WEB-519 UI-WEB-436 ${kind}: refresh drops ${what} and writes nothing at the template`, onPage(none), read(wrong, PAGE));
      }
      // convert: one element, none, two elements (UI-WEB-519, UI-WEB-517, UI-WEB-518).
      const conv = async (y) => {
        const root = project(elements({ default: rowSample(shape.sample(TPL)) }), { [PAGE]: onPage(rowCopy(copyShapes[kind](y))) });
        const before = read(root, SAMPLE('row'));
        const out = await exec(root, 'convert');
        return { root, out, before };
      };
      const one = await conv('\n    <em class="more">E</em>');
      check(`UI-WEB-519 UI-WEB-517 ${kind}: a copy with one element at the template matches the state of the row`, /DS-ROW default/.test(copies(one.out)) && unmatched(one.out).length === 0, JSON.stringify(one.out.lines));
      check(`UI-WEB-519 UI-WEB-518 ${kind}: the record is written on the element at that place, and the result is the instance with the fill`, read(one.root, PAGE).includes(wrote(rowInst(shape.inst(`\n    ${ex('extra')}`)))), read(one.root, PAGE));
      eq(`UI-WEB-518 UI-WEB-204 ${kind}: the instance passes check --release, and a second convert changes nothing`, `${sum(await exec(one.root, 'check', '--release'))}|0 ${SUMMARY(0, 0, 0, 0)}`, `${checkedNone}|${sum(await exec(one.root, 'convert'))}`);
      eq(`UI-WEB-517 ${kind}: convert writes no template slot into a sample`, one.before, read(one.root, SAMPLE('row')));
      const zero = await conv('');
      check(`UI-WEB-519 UI-WEB-517 ${kind}: a copy with nothing at the template matches, recorded as nothing`, /DS-ROW default/.test(copies(zero.out)) && unmatched(zero.out).length === 0 && read(zero.root, PAGE).includes(rowInst(shape.inst(''))), JSON.stringify(zero.out.lines));
      const two = await conv('\n    <em class="more">E</em><b>F</b>');
      check(`UI-WEB-519 UI-WEB-517 ${kind}: a copy with two elements at the template stays unmatched`, unmatched(two.out).length === 1 && /DS-ROW no state matches/.test(unmatched(two.out)[0]) && !read(two.root, PAGE).includes('data-ds-slot="extra"'), JSON.stringify(two.out.lines));
    }

    // One name at two places of one own fill is two marks, and a name that another slot of the row holds is no clash there (UI-WEB-512).
    const twoNodes = rowSample(gridS(`${KEEP}\n    ${TPL}\n  ${TPL}`, false) + gridS(`${KEEP}${TPL}`, false) + '<em class="row__extra" data-ds-slot="extra"></em>');
    const twoInst = rowInst(gridS(`${KEEP}${ex('extra', 'one')}`, false) + gridS(`${KEEP}${ex('extra', 'two')}`, false) + '<em class="row__extra">x</em>');
    const rootTwo = project(elements({ default: twoNodes }), { [PAGE]: onPage(twoInst) });
    const found = sum(await exec(rootTwo, 'check'));
    check('UI-WEB-512 UI-WEB-338 one name at several places of own fills and on the own markup is no clash: no EMBED-NODE-SLOT, no EMBED-NO-SLOT', !/EMBED-NODE-SLOT|EMBED-NO-SLOT|EMBED-SOURCE/.test(found), found);

    // UI-WEB-519: template slots of one name side by side in one parent pair in order with the elements that carry the name, in an own fill and in a closed fill.
    const shapes2 = {
      'an own fill': { sample: (inner) => gridS(`${KEEP}${inner}`, false) + gridS(KEEP, false), inst: (inner) => gridS(`${KEEP}${inner}`, false) + gridS(KEEP, false), copy: (inner) => gridCopy2(`${KEEP}${inner}`) + gridCopy2(KEEP) },
      'a closed fill': { sample: (inner) => gridS(`${KEEP}${inner}`, true), inst: (inner) => gridS(`${KEEP}${inner}`, true), copy: (inner) => gridCopy2(`${KEEP}${inner}`) },
    };
    function gridCopy2(inner) { return `<div data-ds="DS-GRID@1" class="grid">${inner}</div>`; }
    const pair = `\n    ${TPL}\n    ${TPL}\n    <u>y</u>\n  `;
    const fills = (e, f) => `${e === '' ? '' : `\n    ${e}`}${f === '' ? '' : `\n    ${f}`}\n    <u>y</u>\n  `;
    for (const [kind, shape] of Object.entries(shapes2)) {
      const mk = (text) => project(elements({ default: rowSample(shape.sample(pair)) }), { [PAGE]: onPage(text) });
      const EE = ex('extra', 'E');
      const FF = ex('extra', 'F');
      for (const [what, e, f] of [['both filled', EE, FF], ['only the first filled', EE, ''], ['none filled', '', '']]) {
        const text = rowInst(shape.inst(fills(e, f)));
        const root = mk(text);
        const base = sum(await exec(root, 'check'));
        check(`UI-WEB-519 UI-WEB-512 ${kind}: two template slots of one name side by side, ${what}: check is clean`, /^0 ui-web-embed: OK/.test(base), base);
        const n = (base.match(/\((\d+) checked/) || [0, 0])[1];
        eq(`UI-WEB-519 UI-WEB-155 ${kind}, ${what}: refresh keeps every fill byte for byte, each at the template it pairs with, and a second refresh changes nothing`, `${onPage(text)}|0 ui-web-embed: OK (0 refreshed, ${n} unchanged)`, `${(await exec(root, 'refresh'), read(root, PAGE))}|${sum(await exec(root, 'refresh'))}`);
        const stale = mk(text.replace('<u>y</u>', '<u>STALE</u>'));
        await exec(stale, 'refresh');
        eq(`UI-WEB-519 UI-WEB-436 ${kind}, ${what}: a stale rest of the fill is rewritten and no fill is written twice or lost`, onPage(text), read(stale, PAGE));
        const copy = rowCopy(shape.copy(fills(e.replace(' data-ds-slot="extra"', ''), f.replace(' data-ds-slot="extra"', ''))));
        const conv = mk(copy);
        const out = await exec(conv, 'convert');
        check(`UI-WEB-519 UI-WEB-517 ${kind}, ${what}: a copy that holds the elements there matches the state`, unmatched(out).length === 0 && /DS-ROW default/.test(copies(out)), JSON.stringify(out.lines));
        eq(`UI-WEB-518 UI-WEB-204 ${kind}, ${what}: convert writes the records in order, the instance passes check --release, and a second convert changes nothing`, wrote(`${onPage(text)}|${base}|0 ${SUMMARY(0, 0, 0, 0)}`), `${read(conv, PAGE)}|${sum(await exec(conv, 'check', '--release'))}|${sum(await exec(conv, 'convert'))}`);
      }
    }
  }

  // ---- UI-WEB-522: EMBED-NODE-SLOT outside every fill, for a name that the element already uses ---------------------------------------------------------
  {
    const NODE_LINE = (line) => `1 EMBED-NODE-SLOT ${SAMPLE('card')}:${line} extra name already a slot of the element`;
    const reached = `EMBED-SOURCE-UNPARSABLE ${PAGE}:3 DS-CARD default ${SAMPLE('card')} node slot refused: name already a slot of the element`;
    const plainInst = '<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  <div class="card__body">Body</div>\n</article>';
    const plainCopy = '<article data-ds="DS-CARD@1" class="card">\n  <div class="card__body">Body</div>\n</article>';
    const shell = (...lines) => `<article data-ds="DS-CARD@1" class="card">\n${lines.map((l) => `  ${l}`).join('\n')}\n</article>\n`;
    const TIP_NODE = '<a data-ds="DS-TIP@1" class="tip" data-ds-state="default" data-ds-slot="extra">Tip</a>';
    for (const [what, sample, line] of [
      ['a slot element of the own markup holds the name', shell('<div class="card__body" data-ds-slot="extra">Body</div>', TPL), 3],
      ['the own markup holds the name after the template', shell(TPL, '<div class="card__body" data-ds-slot="extra">Body</div>'), 2],
      ['another template slot holds the name', shell('<div class="card__body">Body</div>', TPL, TPL), 4],
      ['a node slot holds the name', shell(TIP_NODE, '<div class="card__body">Body</div>', TPL), 4],
    ]) {
      const root = project(card({ default: sample }), { [PAGE]: onPage(plainInst) });
      eq(`UI-WEB-522 UI-WEB-490 ${what}: the template is EMBED-NODE-SLOT at its start tag, the name as written, and the instance that reaches the sample is unusable`, `${NODE_LINE(line)}|${reached}`, sum(await exec(root, 'check')));
      const before = read(root, SAMPLE('card'));
      eq(`UI-WEB-522 UI-WEB-373 UI-WEB-164 ${what}: refresh prints the same lines and writes no correction`, `${NODE_LINE(line)}|${reached}|${onPage(plainInst)}|${before}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}|${read(root, SAMPLE('card'))}`);
      const conv = project(card({ default: sample }), { [PAGE]: onPage(plainCopy) });
      eq(`UI-WEB-522 UI-WEB-491 UI-WEB-205 ${what}: each copy is CONVERT-UNMATCHED with the reason sample unusable: node slot refused`, `1 CONVERT-UNMATCHED ${PAGE}:3 DS-CARD sample unusable: node slot refused: name already a slot of the element|${SUMMARY(0, 0, 1, 0)}`, sum(await exec(conv, 'convert')));
    }
    // A sample with no instance that reaches it is judged all the same (UI-WEB-490): no instance is needed.
    const alone = project(card({ default: shell('<div class="card__body" data-ds-slot="extra">Body</div>', TPL) }));
    eq('UI-WEB-522 UI-WEB-402 the refusal is judged for the sample with no instance that reads it', NODE_LINE(3), sum(await exec(alone, 'check')));
    // Inside a fill no name clash is judged and EMBED-NODE-SLOT is never printed (UI-WEB-522, UI-WEB-496): the closed-fill panel repeats the name of a slot of the own markup.
    const own = `<section data-ds="DS-PANEL@1" class="panel">\n  <p class="panel__own" data-ds-slot="extra">Own</p>\n  ${closedBox(`${LEAD}\n    ${TPL}\n  `)}\n</section>\n`;
    const ownInst = `<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  <p class="panel__own" data-ds-slot="extra">Mine</p>\n  ${closedBox(filledOf(EM))}\n</section>`;
    const rootOwn = project(panel({ default: own }), { [PAGE]: onPage(ownInst) });
    eq('UI-WEB-522 UI-WEB-496 UI-WEB-512 a template slot inside a closed fill whose name the own markup holds is no clash: no finding, both fills kept', `${OK(2)}|${REFRESHED(0, 2)}|${onPage(ownInst)}`, `${sum(await exec(rootOwn, 'check'))}|${sum(await exec(rootOwn, 'refresh'))}|${read(rootOwn, PAGE)}`);
  }

  // ---- UI-WEB-523: a template that is no template slot is no mark and gives no finding ------------------------------------------------------------------
  {
    const shell = (tpl) => `<article data-ds="DS-CARD@1" class="card">\n  <h3 class="card__title">Title</h3>\n  ${tpl}\n</article>\n`;
    const inst = (tpl) => `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  <h3 class="card__title">Title</h3>\n  ${tpl}\n</article>`;
    for (const [what, tpl] of [
      ['one that holds markup', '<template data-ds-slot="extra"><b>b</b></template>'],
      ['one that holds whitespace only', '<template data-ds-slot="extra"> </template>'],
      ['one whose value is no slot name', '<template data-ds-slot="Bad_Name"></template>'],
      ['one with an empty value', '<template data-ds-slot=""></template>'],
    ]) {
      const written = onPage(inst(tpl));
      const root = project(card({ default: shell(tpl) }), { [PAGE]: written });
      eq(`UI-WEB-523 UI-WEB-496 UI-WEB-507 ${what} is no mark and gives no finding: check is clean`, OK(1), sum(await exec(root, 'check')));
      eq(`UI-WEB-523 UI-WEB-175 UI-WEB-499 ${what} stays the markup of the sample, written into every instance as it stands, attribute included`, `${REFRESHED(0, 1)}|${written}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
      // The instance that has no template there gets it from the sample.
      const stale = project(card({ default: shell(tpl) }), { [PAGE]: onPage(inst('').replace('\n  \n', '\n')) });
      await exec(stale, 'refresh');
      eq(`UI-WEB-523 UI-WEB-177 ${what}: an instance without it is written with it`, written, read(stale, PAGE));
      // A copy that holds it matches, and the instance carries it as the sample has it.
      const conv = project(card({ default: shell(tpl) }), { [PAGE]: onPage(inst(tpl).replace(' data-ds-state="default"', '')) });
      const out = await exec(conv, 'convert');
      eq(`UI-WEB-523 UI-WEB-194 ${what}: a copy that holds the same template matches the state and converts to the instance`, `${written}|${SUMMARY(0, 1, 0, 0)}`, `${read(conv, PAGE)}|${summaryOf(out)}`);
    }
    // The name is no slot name of the element, so no instance fills it (UI-WEB-523): an element of that name is EMBED-NO-SLOT as for any name the sample does not mark.
    const noFill = project(card({ default: shell('<template data-ds-slot="extra"><b>b</b></template>') }), { [PAGE]: onPage(inst('<template data-ds-slot="extra"><b>b</b></template>\n  <em class="more" data-ds-slot="extra">E</em>')) });
    eq('UI-WEB-523 UI-WEB-175 a template that holds markup is no content slot: an instance cannot fill its name', `1 EMBED-NO-SLOT ${PAGE}:3 DS-CARD default extra`, sum(await exec(noFill, 'check')));
    // `data-ds` on the template: it is a nested root, no template slot, as it was.
    const ds = `<template data-ds="DS-TIP@1" class="tip" data-ds-state="default" data-ds-slot="extra">Tip</template>`;
    const rootDs = project(card({ default: shell(ds) }), { [PAGE]: onPage(inst(ds)) });
    check('UI-WEB-523 a template that carries data-ds is no template slot and no EMBED-NODE-SLOT is printed for it', !sum(await exec(rootDs, 'check')).includes('EMBED-NODE-SLOT'), sum(await exec(rootDs, 'check')));
    // `data-ds-closed-slot` on the template: no template slot, and no node-slot finding; the attribute is refused as for any plain element (UI-WEB-507).
    const cl = '<template data-ds-slot="extra" data-ds-closed-slot="extra"></template>';
    const rootCl = project(card({ default: shell(cl) }));
    eq('UI-WEB-523 UI-WEB-507 UI-WEB-427 a template that carries data-ds-closed-slot is no template slot: the attribute is refused as on any plain element, with no EMBED-NODE-SLOT', `1 EMBED-CLOSED-SLOT ${SAMPLE('card')}:3 extra outside a passed-through place`, sum(await exec(rootCl, 'check')));
    // Inside the fill of an open slot a template slot is no mark of the element (UI-WEB-512, UI-WEB-190): it belongs to the instances nested there.
    const open = `<section data-ds="DS-PANEL@1" class="panel">\n  <div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body"><p>P</p>\n    ${TPL}\n  </div></div>\n</section>\n`;
    const openInst = onPage(open.replace('class="panel">', 'class="panel" data-ds-state="default">').trim());
    const rootOpen = project(panel({ default: open }), { [PAGE]: openInst });
    eq('UI-WEB-512 UI-WEB-523 UI-WEB-190 a template slot inside the fill of an open slot is no mark: no finding, and the markup stays as the sample has it', `${OK(2)}|${REFRESHED(0, 2)}|${openInst}`, `${sum(await exec(rootOpen, 'check'))}|${sum(await exec(rootOpen, 'refresh'))}|${read(rootOpen, PAGE)}`);
  }

  // ---- UI-WEB-521, UI-WEB-524: a combination of states, a sample with no template slot, and the node slot beside it ------------------------------------
  {
    const comb = { default: panelSample(undefined, 'panel'), wide: panelSample(undefined, 'panel panel-wide'), tinted: panelSample(undefined, 'panel panel-tinted') };
    const text = panelInst(filledOf(EM), 'wide tinted', 'panel panel-wide panel-tinted');
    const root = project(panel(comb, { base: 'default' }), { [PAGE]: onPage(text) });
    eq('UI-WEB-521 UI-WEB-225 a template slot of the composed result of an instance of several states is a slot of the element: check and refresh keep the fill', `${OK(4)}|${REFRESHED(0, 4)}|${onPage(text)}`, `${sum(await exec(root, 'check'))}|${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    const none = panelInst(NOTHING, 'wide tinted', 'panel panel-wide panel-tinted');
    const rootNone = project(panel(comb, { base: 'default' }), { [PAGE]: onPage(none) });
    eq('UI-WEB-521 UI-WEB-515 an instance of several states that holds nothing at the place is no drift', `${OK(4)}|${REFRESHED(0, 4)}|${onPage(none)}`, `${sum(await exec(rootNone, 'check'))}|${sum(await exec(rootNone, 'refresh'))}|${read(rootNone, PAGE)}`);
    const copy = `<section data-ds="DS-PANEL@1" class="panel panel-wide panel-tinted">\n  <div data-ds="DS-BOX@1" class="box"><div class="box__body">${filledOf('<em class="more">E</em>')}</div></div>\n</section>`;
    const conv = project(panel(comb, { base: 'default' }), { [PAGE]: onPage(copy) });
    const out = await exec(conv, 'convert');
    eq('UI-WEB-521 UI-WEB-518 a copy of a combination converts with the element recorded as the fill, and the result passes check', wrote(`${onPage(text)}|${OK(4)}`), `${read(conv, PAGE)}|${sum(await exec(conv, 'check', '--release'))}`);
    check('UI-WEB-521 the copy is reported as converted to the combination and nothing is unmatched', unmatched(out).length === 0 && /DS-PANEL wide,tinted/.test(copies(out)), JSON.stringify(out.lines));

    // A sample with no template slot is read as before: an element at the place is no fill, and the name is no slot (UI-WEB-521).
    const plain = project(panel({ default: panelSample(`${LEAD}\n  `) }), { [PAGE]: onPage(panelInst(filledOf(EM))) });
    eq('UI-WEB-521 UI-WEB-498 a sample that marks no template slot is read as before: the element at the place is drift, and refresh drops it', `${DRIFT(3)}|${REFRESHED(1, 1)}|${onPage(panelInst(NOTHING))}`, `${sum(await exec(plain, 'check'))}|${sum(await exec(plain, 'refresh'))}|${read(plain, PAGE)}`);
    // A copy that converts to the same bytes with the same line before the template slot is marked converts so after it.
    const convertWith = async (sample) => {
      const root = project(panel({ default: sample }), { [PAGE]: onPage(panelCopy(NOTHING)) });
      const o = await exec(root, 'convert');
      return `${copies(o)}|${summaryOf(o)}|${read(root, PAGE)}`;
    };
    eq('UI-WEB-521 UI-WEB-498 a copy that holds nothing at the place converts to the same bytes with the same CONVERT-COPY line before and after the sample marks the template slot', await convertWith(panelSample(`${LEAD}\n  `)), await convertWith(SAMPLE_DEFAULT));

    // UI-WEB-524: a template slot is a place where an instance owns one element, as a node slot is: both stand in one sample and are filled side by side.
    const both = `<article data-ds="DS-CARD@1" class="card">\n  <a data-ds="DS-TIP@1" class="tip" data-ds-state="default" data-ds-slot="lead">Tip</a>\n  ${TPL}\n</article>\n`;
    const bothInst = `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  <b data-ds-slot="lead">L</b>\n  <em class="more" data-ds-slot="extra">E</em>\n</article>`;
    const rootBoth = project(card({ default: both }), { [PAGE]: onPage(bothInst) });
    eq('UI-WEB-524 UI-WEB-486 UI-WEB-514 a node slot and a template slot in one sample are filled side by side: check is clean, refresh keeps both', `${OK(2)}|${REFRESHED(0, 2)}|${onPage(bothInst)}`, `${sum(await exec(rootBoth, 'check'))}|${sum(await exec(rootBoth, 'refresh'))}|${read(rootBoth, PAGE)}`);
    const bothNone = `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  <a data-ds="DS-TIP@1" class="tip" data-ds-state="default">Tip</a>\n</article>`;
    const rootBothNone = project(card({ default: both }), { [PAGE]: onPage(bothNone) });
    eq('UI-WEB-524 UI-WEB-487 the default node of the node slot is written and nothing at the template slot', `${OK(2)}|${REFRESHED(0, 2)}|${onPage(bothNone)}`, `${sum(await exec(rootBothNone, 'check'))}|${sum(await exec(rootBothNone, 'refresh'))}|${read(rootBothNone, PAGE)}`);
  }

  // ---- UI-DSG-119 to UI-DSG-123: the text the layer gives the Designer ------------------------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const start = style.indexOf('**A place that takes at most one element of the caller and has no default: a template slot.**');
    const section = style.slice(start, style.indexOf('\n', start));
    check('UI-DSG-119 the text exists in the embedded section, after the node slot', start > style.indexOf('**A place that takes the caller\'s element with no wrapper: a node slot.**'));
    check('UI-DSG-119 UI-WEB-511 the text says when to write a template slot: a projection point where a caller may put one element of its own and by default nothing stands', /the element ends or holds a projection point where a caller may put one element of its own and by default nothing stands/.test(section));
    check('UI-DSG-119 it says how: an empty template with data-ds-slot, a slot name, nothing between the tags, not even whitespace', /write an empty `<template data-ds-slot="<name>"><\/template>` there, with a slot name and nothing between the tags, not even whitespace/.test(section));
    check('UI-DSG-119 UI-DSG-110 UI-DSG-62 it says that the template renders nothing, and names the node slot and the content slot as the other choices', /The template renders nothing\. Use the node slot above when the default is an element, and a content slot when the content is the children of a wrapper/.test(section));
    check('UI-DSG-119 UI-WEB-514 UI-WEB-517 it says that no command writes a template slot, and that the template is never written into an instance', /No command writes a template slot, so you write it by hand, and the template is never written into an instance/.test(section));
    check('UI-DSG-120 UI-DSG-124 UI-WEB-513 the text says how an instance fills it: one element of its own that carries data-ds-fill with the name, or data-ds-slot where it is read, where the template stands, no wrapper', /An instance fills a template slot by writing, where the template stands, one element of its own that carries `data-ds-fill` with the name of the slot \(or `data-ds-slot`, where the bullet on `data-ds-fill` below says it is read\), with no wrapper around it/.test(section));
    check('UI-DSG-120 UI-WEB-514 it says that an instance that writes none has nothing there and the template is removed with the whitespace before it', /an instance that writes none has nothing there, and the template is removed with the whitespace before it/.test(section));
    check('UI-DSG-120 UI-WEB-515 UI-DSG-60 it says that refresh keeps the element and judges the instances in it on their own, and an instance that lost the attribute is drift and gets nothing there', /`refresh` keeps the element as written and judges the instances in it on their own, and an instance that lost the attribute is drift and gets nothing at the place/.test(section));
    check('UI-DSG-120 UI-WEB-516 it says that the same name on two elements, or a name the sample does not mark as a slot, is EMBED-NO-SLOT', /The same name on two elements, or a name that the sample does not mark as a slot, is `EMBED-NO-SLOT`/.test(section));
    check('UI-DSG-121 UI-WEB-517 UI-WEB-518 the text says that convert matches exactly one element or nothing at the place, writes the attribute on the element, records nothing for an empty point, and leaves text only or several elements unmatched', /`convert` matches a copy that holds exactly one element at the place of the template, whatever its tag, or nothing there, and writes `data-ds-fill` on that element, a copy with nothing there recorded as nothing; a copy with text only or with several elements there stays unmatched/.test(section));
    check('UI-DSG-121 UI-WEB-520 UI-DSG-63 it says that two states that differ by the presence, the place or the name of a template slot are distinct, since the neutral form keeps the empty template', /Two states that differ by the presence, the place or the name of a template slot are distinct states, since the neutral form keeps the empty template/.test(section));
    check('UI-DSG-122 UI-WEB-512 the text says that a template slot may stand wherever a node slot may stand: outside every fill, inside an own fill and inside a closed fill', /A template slot may stand wherever a node slot may stand: outside every fill, inside an own fill of the element and inside a closed fill/.test(section));
    check('UI-DSG-122 UI-WEB-519 UI-DSG-113 it says that inside a fill it is told by its node, one name may stand at several places, an instance fills it at its place, and refresh, check and convert treat it as outside every fill', /Inside a fill it is told by its node and never by its name, so one name may stand at several such places, an instance fills it at its place with one element that carries the name, and `refresh`, `check` and `convert` treat it there as outside every fill/.test(section));
    check('UI-DSG-122 UI-WEB-521 it says that a template inside the fill of an open slot is no slot of the element, and that a sample with no template slot is read as before', /A template inside the fill of an open slot belongs to the instances nested there and is no slot of the element, and a sample with no template slot is read exactly as before/.test(section));
    check('UI-DSG-123 UI-WEB-522 UI-DSG-112 the text says that a template slot outside every fill whose name is already a slot is EMBED-NODE-SLOT, fails check and refresh, makes each instance and copy unusable, and is cleared by renaming', /is refused as `EMBED-NODE-SLOT <file>:<line> <name> name already a slot of the element`; it fails `check` and `refresh`, each instance and copy that reaches such a sample is unusable, and you clear it by renaming the template slot/.test(section));
    check('UI-DSG-123 UI-WEB-523 it says that a template that holds anything, has no slot name, or carries data-ds or data-ds-closed-slot is no slot, gives no finding and stays markup, cleared by emptying it and writing a valid name', /holds anything between its tags, whose value is no slot name, or that carries `data-ds` or `data-ds-closed-slot`, is no slot of the element, gives no finding and stays the markup of the sample; clear it by emptying the template and writing a valid name/.test(section));
  }

  // ---- UI-WEB-519: a template slot takes a position only when filled, so a marked sibling after it pairs in order ----------------------------------------
  {
    const TAG = (v) => `<span class="panel__tag" data-ds-text="tag">${v}</span>`;
    const sampleInner = `${LEAD}\n    ${TPL}\n    ${TAG('T')}\n  `;
    const mk = (inner) => project(panel({ default: panelSample(sampleInner) }), { [PAGE]: onPage(inner) });
    const emptyInst = panelInst(`${LEAD}\n    ${TAG('MINE')}\n  `);
    const filledInst = panelInst(`${LEAD}\n    ${EM}\n    ${TAG('MINE')}\n  `);
    for (const [what, text] of [['leaves the point empty', emptyInst], ['fills the point', filledInst]]) {
      const root = mk(text);
      eq(`UI-WEB-519 UI-WEB-514 an instance that ${what} keeps its value at the mark after the template: check is clean`, OK(2), sum(await exec(root, 'check')));
      eq(`UI-WEB-519 UI-WEB-155 refresh keeps the value and the fill byte for byte (${what}), and a second refresh changes nothing`, `${REFRESHED(0, 2)}|${onPage(text)}|${REFRESHED(0, 2)}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}|${sum(await exec(root, 'refresh'))}`);
      const stale = mk(text.replace('>Lead<', '>STALE<'));
      await exec(stale, 'refresh');
      eq(`UI-WEB-519 UI-WEB-436 refresh rewrites the rest of the fill and puts the value back at the later mark (${what})`, onPage(text), read(stale, PAGE));
    }
    // convert, a copy with one element at the point and with none; the value of the mark is the copy's own.
    for (const [what, inner, want] of [
      ['one element at the point', `${LEAD}\n    <em class="more">E</em>\n    ${TAG('MINE')}\n  `, filledInst],
      ['nothing at the point', `${LEAD}\n    ${TAG('MINE')}\n  `, emptyInst],
    ]) {
      const root = mk(panelCopy(inner));
      const out = await exec(root, 'convert');
      check(`UI-WEB-519 UI-WEB-517 a copy with ${what} and a marked sibling after it matches the state`, unmatched(out).length === 0 && /DS-PANEL default/.test(copies(out)), JSON.stringify(out.lines));
      eq(`UI-WEB-519 UI-WEB-518 convert writes ${what} as the instance, the value of the mark kept`, wrote(onPage(want)), read(root, PAGE));
      eq(`UI-WEB-519 UI-WEB-204 the converted instance passes check --release and a second convert changes nothing`, `${OK(2)}|0 ${SUMMARY(0, 0, 0, 0)}`, `${sum(await exec(root, 'check', '--release'))}|${sum(await exec(root, 'convert'))}`);
    }
  }

  // ---- UI-WEB-519: the same on the own markup, outside every fill: a record that passes through a nested root after the template pairs in order ----------
  {
    const LBL = '<i data-ds="DS-LBL@1" class="lbl" data-ds-text="label">L</i>\n';
    const SAMPLE_TOP = `<article data-ds="DS-CARD@1" class="card">\n  ${TPL}\n  <i data-ds="DS-LBL@1" class="lbl" data-ds-state="default" data-ds-text="label">L</i>\n</article>\n`;
    const lbl = (v) => `<i data-ds="DS-LBL@1" class="lbl" data-ds-state="default" data-ds-text="label">${v}</i>`;
    const inst = (fill) => `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  ${fill === '' ? '' : `${fill}\n  `}${lbl('MINE')}\n</article>`;
    const mk = (text) => project({ ...card({ default: SAMPLE_TOP }), lbl: { id: 'DS-LBL', samples: { default: LBL } } }, { [PAGE]: onPage(text) });
    const copyOf = (fill) => `<article data-ds="DS-CARD@1" class="card">\n  ${fill === '' ? '' : `${fill}\n  `}<i data-ds="DS-LBL@1" class="lbl">MINE</i>\n</article>`;
    for (const [what, fill] of [['leaves the point empty', ''], ['fills the point', EM]]) {
      const text = inst(fill);
      const root = mk(text);
      const found = sum(await exec(root, 'check'));
      eq(`UI-WEB-519 UI-WEB-514 an instance that ${what} keeps the record that passes through the nested root after the template: check is clean`, OK(2), found);
      eq(`UI-WEB-519 UI-WEB-155 refresh keeps it byte for byte (${what}), and a second refresh changes nothing`, `${REFRESHED(0, 2)}|${onPage(text)}|${REFRESHED(0, 2)}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}|${sum(await exec(root, 'refresh'))}`);
      const conv = mk(copyOf(fill));
      const out = await exec(conv, 'convert');
      check(`UI-WEB-519 UI-WEB-517 a copy that ${what} and holds the nested root after the template matches the state`, unmatched(out).length === 0 && /DS-CARD default/.test(copies(out)), JSON.stringify(out.lines));
      eq(`UI-WEB-519 UI-WEB-518 convert writes the instance (${what}), and it passes check --release and a second convert changes nothing`, `${onPage(text)}|${OK(2)}|0 ${SUMMARY(0, 0, 0, 0)}`, `${read(conv, PAGE)}|${sum(await exec(conv, 'check', '--release'))}|${sum(await exec(conv, 'convert'))}`);
    }
  }

  // ---- UI-WEB-519, UI-WEB-427: the attribute the expansion writes after a template slot is accepted whether the point is filled or empty ---------------------
  {
    const CL = ' data-ds-closed-slot="content"';
    const BOXC = '<div data-ds="DS-BOX@1" class="box"><span class="box__label" data-ds-text="label">Box</span><div class="box__body" data-ds-slot="content">Empty</div></div>\n';
    const boxC = (label, body) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label" data-ds-text="label">${label}</span><div class="box__body" data-ds-slot="content">${body}</div></div>`;
    const TRAY = '<div data-ds="DS-TRAY@1" class="tray" data-ds-slot="content">Empty</div>\n';
    const trayC = (body, attr = '') => `<div data-ds="DS-TRAY@1" class="tray" data-ds-state="default" data-ds-slot="content"${attr}>${body}</div>`;
    const SHELL = '<div data-ds="DS-SHELL@1" class="shell" data-ds-slot="main">Empty</div>\n';
    const BLOCK = `<section data-ds="DS-BLOCK@1" class="block">${TPL}${trayC(boxC('Box', 'A'), CL)}</section>\n`;
    const elements = { box: { id: 'DS-BOX', samples: { default: BOXC } }, tray: { id: 'DS-TRAY', samples: { default: TRAY } }, shell: { id: 'DS-SHELL', samples: { default: SHELL } }, block: { id: 'DS-BLOCK', samples: { default: BLOCK } } };
    const stage = (inner) => `<div class="stage">\n<div data-ds="DS-SHELL@1" class="shell" data-ds-state="default" data-ds-slot="main">\n${inner}\n</div>\n<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n</div>\n`;
    const closedLines = (r) => r.lines.filter((l) => l.startsWith('EMBED-CLOSED-SLOT'));
    for (const [what, inst] of [
      ['leaves the point empty', '<section data-ds="DS-BLOCK@1" data-ds-state="default"></section>'],
      ['fills the point', '<section data-ds="DS-BLOCK@1" data-ds-state="default"><em class="more" data-ds-slot="extra">E</em></section>'],
    ]) {
      const root = project(elements, { [PAGE]: stage(inst) });
      await exec(root, 'refresh');
      const after = read(root, PAGE);
      check(`UI-WEB-519 UI-WEB-427 refresh writes the attribute at the tray after the template slot when the instance ${what}`, after.includes(`data-ds-slot="content"${CL}>`) && !after.includes('<template'), after);
      const c = await exec(root, 'check');
      eq(`UI-WEB-519 UI-WEB-401 check accepts what refresh wrote when the instance ${what}: no EMBED-CLOSED-SLOT`, '0|', `${c.code}|${closedLines(c).join('|')}`);
      await exec(root, 'refresh');
      eq(`UI-WEB-519 UI-WEB-155 a second refresh changes nothing when the instance ${what}`, after, read(root, PAGE));
    }
  }

  // ---- UI-WEB-517, UI-WEB-518: several template slots in one list, a filler that bears the tag of the fixed sibling after it ---------------------------------
  {
    const SEVERAL = '<article data-ds="DS-CARD@1" class="card">\n  <h3 class="card__title">Title</h3>\n  <template data-ds-slot="a"></template>\n  <p class="fixed">F</p>\n  <template data-ds-slot="b"></template>\n  <footer>f</footer>\n</article>\n';
    const mine = (name) => `<p class="mine"${name === null ? '' : ` data-ds-slot="${name}"`}>x</p>`;
    const body = (a, b) => `<h3 class="card__title">Title</h3>${a === null ? '' : `\n  ${a}`}\n  <p class="fixed">F</p>${b === null ? '' : `\n  ${b}`}\n  <footer>f</footer>`;
    const inst = (a, b) => `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  ${body(a, b)}\n</article>`;
    const cpy = (a, b) => `<article data-ds="DS-CARD@1" class="card">\n  ${body(a, b)}\n</article>`;
    const cases = [
      ['none filled', null, null],
      ['the first filled by a p, as the fixed sibling after it is', mine('a'), null],
      ['the second filled by a p, as the fixed sibling before it is', null, mine('b')],
      ['both filled by a p', mine('a'), mine('b')],
      ['the first filled by an em', '<em class="mine" data-ds-slot="a">x</em>', null],
      ['the second filled by a footer, as the fixed sibling after it is', null, '<footer class="mine" data-ds-slot="b">x</footer>'],
      ['both filled by a footer and a p', '<footer class="mine" data-ds-slot="a">x</footer>', mine('b')],
    ];
    for (const [what, a, b] of cases) {
      const strip = (t) => (t === null ? null : t.replace(/ data-ds-slot="[ab]"/, ''));
      const root = project(card({ default: SEVERAL }), { [PAGE]: onPage(cpy(strip(a), strip(b))) });
      const out = await exec(root, 'convert');
      check(`UI-WEB-517 UI-WEB-519 a copy with ${what} matches the state, whatever the tag of the filler`, unmatched(out).length === 0 && /DS-CARD default/.test(copies(out)), JSON.stringify(out.lines));
      eq(`UI-WEB-518 UI-WEB-204 convert writes the records at the slots the elements fill (${what}), the instance passes check --release, and a second convert changes nothing`, wrote(`${onPage(inst(a, b))}|${OK(1)}|0 ${SUMMARY(0, 0, 0, 0)}`), `${read(root, PAGE)}|${sum(await exec(root, 'check', '--release'))}|${sum(await exec(root, 'convert'))}`);
      const written = project(card({ default: SEVERAL }), { [PAGE]: onPage(inst(a, b)) });
      eq(`UI-WEB-519 UI-WEB-515 an instance with ${what}: check is clean and refresh changes nothing`, `${OK(1)}|${REFRESHED(0, 1)}|${onPage(inst(a, b))}`, `${sum(await exec(written, 'check'))}|${sum(await exec(written, 'refresh'))}|${read(written, PAGE)}`);
    }
  }

  // ---- UI-WEB-523: a template with no end tag --------------------------------------------------------------------------------------------------------------
  {
    const open = '<article data-ds="DS-CARD@1" class="card">\n  <h3 class="card__title">Title</h3>\n  <template data-ds-slot="extra">\n</article>\n';
    const instText = '<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  <h3 class="card__title">Title</h3>\n</article>';
    const root = project(card({ default: open }), { [PAGE]: onPage(instText) });
    const reason = 'sample unparsable: an element inside the root has no end tag, so the nesting is uncertain';
    const line = `1 EMBED-SOURCE-UNPARSABLE ${PAGE}:3 DS-CARD default ${SAMPLE('card')} ${reason}`;
    eq('UI-WEB-523 UI-WEB-241 a template with no end tag is no template slot: the instance is EMBED-SOURCE-UNPARSABLE with the reason of the element that no end tag closes, and no EMBED-NODE-SLOT', line, sum(await exec(root, 'check')));
    eq('UI-WEB-523 UI-WEB-241 refresh gives the same line and leaves the instance untouched', `${line}|${onPage(instText)}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    const conv = project(card({ default: open }), { [PAGE]: onPage('<article data-ds="DS-CARD@1" class="card">\n  <h3 class="card__title">Title</h3>\n</article>') });
    const out = sum(await exec(conv, 'convert'));
    check('UI-WEB-523 UI-WEB-266 convert gives CONVERT-UNMATCHED with the reason sample unparsable, and prints no EMBED-NODE-SLOT', /CONVERT-UNMATCHED .* DS-CARD sample unusable: sample unparsable/.test(out) || /CONVERT-UNMATCHED .*sample unparsable/.test(out), out);
    check('UI-WEB-523 the unclosed template gives no EMBED-NODE-SLOT', !out.includes('EMBED-NODE-SLOT'), out);
  }

  // ---- UI-WEB-512: a template in the default content of an own content slot is no template slot ---------------------------------------------------------
  {
    const BODY = '<div class="card__body" data-ds-slot="body">Body <template data-ds-slot="extra"></template></div>';
    const sample = (more) => `<article data-ds="DS-CARD@1" class="card">\n  ${BODY}${more}\n</article>\n`;
    const inst = (body, more = '') => `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  ${body}${more}\n</article>`;
    const dflt = '<div class="card__body">Body <template data-ds-slot="extra"></template></div>';
    const rootD = project(card({ default: sample('') }), { [PAGE]: onPage(inst(dflt)) });
    eq('UI-WEB-512 UI-WEB-523 a template in the default content of an own content slot stays markup: check is clean and refresh writes it into the instance as the sample has it', `${OK(1)}|${REFRESHED(0, 1)}|${onPage(inst(dflt))}`, `${sum(await exec(rootD, 'check'))}|${sum(await exec(rootD, 'refresh'))}|${read(rootD, PAGE)}`);
    const bare = project(card({ default: sample('') }), { [PAGE]: onPage(inst('<div class="card__body">Body </div>')) });
    eq('UI-WEB-512 an instance without it is drift and gets it from the sample', `${DRIFT(3, 'DS-CARD')}|${REFRESHED(1, 0)}|${onPage(inst(dflt))}`, `${sum(await exec(bare, 'check'))}|${sum(await exec(bare, 'refresh'))}|${read(bare, PAGE)}`);
    // The name is no slot of the card, so an element that carries it is EMBED-NO-SLOT, and a content slot of the same name beside it is no clash.
    const both = project(card({ default: sample('\n  <div class="card__extra" data-ds-slot="extra">X</div>') }), { [PAGE]: onPage(inst(dflt, '\n  <div class="card__extra">X</div>')) });
    eq('UI-WEB-512 UI-WEB-523 a content slot of the own markup that bears the name of such a template is no clash: no EMBED-NODE-SLOT', `${OK(1)}|${REFRESHED(0, 1)}`, `${sum(await exec(both, 'check'))}|${sum(await exec(both, 'refresh'))}`);
    // The copy that holds the template converts as it stands, and no element at its place is a fill.
    const conv = project(card({ default: sample('') }), { [PAGE]: onPage(`<article data-ds="DS-CARD@1" class="card">\n  ${dflt}\n</article>`) });
    const out = await exec(conv, 'convert');
    eq('UI-WEB-512 UI-WEB-517 a copy that holds the template in the default content converts to the instance that holds it, and no record is written for it', `${onPage(inst(dflt))}|${SUMMARY(0, 1, 0, 0)}`, `${read(conv, PAGE)}|${summaryOf(out)}`);
  }

  // ---- UI-WEB-517: many template slots in one list, the choice of the empty ones is polynomial ----------------------------------------------------------
  {
    const N = 24;
    const idxs = Array.from({ length: N }, (_, i) => i);
    const SAMPLE_MANY = `<article data-ds="DS-CARD@1" class="card">\n  <h3 class="card__title">Title</h3>${idxs.map((i) => `\n  <template data-ds-slot="s${i}"></template>\n  <p class="fixed f${i}">F${i}</p>`).join('')}\n</article>\n`;
    const filled = new Set([0, 5, 11, 23]);
    const rows = (withRecord, lastClass) => idxs.map((i) => `${filled.has(i) ? `\n  <em class="mine"${withRecord ? ` data-ds-slot="s${i}"` : ''}>x${i}</em>` : ''}\n  <p class="fixed ${i === N - 1 && lastClass !== undefined ? lastClass : `f${i}`}">F${i}</p>`).join('');
    const copy = (lastClass) => `<article data-ds="DS-CARD@1" class="card">\n  <h3 class="card__title">Title</h3>${rows(false, lastClass)}\n</article>`;
    const instance = `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  <h3 class="card__title">Title</h3>${rows(true)}\n</article>`;
    const good = project(card({ default: SAMPLE_MANY }), { [PAGE]: onPage(copy()) });
    const t0 = Date.now();
    const out = await exec(good, 'convert');
    const tGood = Date.now() - t0;
    check(`UI-WEB-517 UI-WEB-519 a copy that fills ${filled.size} of ${N} template slots of one list matches the state`, unmatched(out).length === 0 && /DS-CARD default/.test(copies(out)), JSON.stringify(out.lines));
    eq('UI-WEB-518 UI-WEB-204 convert writes the record of each filled slot, the instance passes check --release and a second convert changes nothing', wrote(`${onPage(instance)}|${OK(1)}|0 ${SUMMARY(0, 0, 0, 0)}`), `${read(good, PAGE)}|${sum(await exec(good, 'check', '--release'))}|${sum(await exec(good, 'convert'))}`);
    const bad = project(card({ default: SAMPLE_MANY }), { [PAGE]: onPage(copy('other')) });
    const t1 = Date.now();
    const o2 = await exec(bad, 'convert');
    const tBad = Date.now() - t1;
    check(`UI-WEB-517 UI-WEB-205 a copy of ${N} template slots that matches nothing is one CONVERT-UNMATCHED at the fixed node that differs`, unmatched(o2).length === 1 && /DS-CARD no state matches; default first differs at line \d+: attribute class/.test(unmatched(o2)[0]), JSON.stringify(o2.lines));
    check(`UI-WEB-517 the choice of the empty slots is polynomial: ${N} slots, a copy that matches nothing, in under 2 s (took ${tBad} ms; the matching copy took ${tGood} ms)`, tBad < 2000 && tGood < 2000, `${tBad} ${tGood}`);
  }

  // ---- UI-WEB-517, UI-WEB-514: text beside template slots, the whitespace that an empty slot takes with it and the texts it leaves side by side -----------------
  {
    // A sample is a list of parts, each after `sep`: a text, a fixed element or a template slot. A copy holds, for each slot, a filler or nothing; an empty slot
    // takes its whitespace and its template away (UI-WEB-514), a filled one leaves the bytes around it.
    const render = (parts, sep, filledBy) => parts.map((q) => {
      if (q.t !== undefined) return `${sep}${q.t}`;
      if (q.e !== undefined) return `${sep}${q.e}`;
      if (filledBy === null) return `${sep}<template data-ds-slot="${q.s}"></template>`;
      const f = filledBy[q.s];
      return f === undefined ? '' : `${sep}${f}`;
    }).join('');
    const wrap = (inner, state) => `<article data-ds="DS-CARD@1" class="card"${state ? ' data-ds-state="default"' : ''}>${inner}\n</article>`;
    const fillerOf = (tag, name, rec) => `<${tag} class="m"${rec ? ` data-ds-slot="${name}"` : ''}>x</${tag}>`;
    const tryAll = async (label, parts, sep, tags) => {
      const slots = parts.filter((q) => q.s !== undefined).map((q) => q.s);
      const sample = `<article data-ds="DS-CARD@1" class="card">${render(parts, sep, null)}\n</article>\n`;
      let bad = 0;
      let first = '';
      for (let mask = 0; mask < (1 << slots.length); mask++) {
        const filledBy = {};
        slots.forEach((name, k) => { if (mask & (1 << k)) filledBy[name] = fillerOf(tags[k % tags.length], name, false); });
        const root = project(card({ default: sample }), { [PAGE]: onPage(wrap(render(parts, sep, filledBy), false)) });
        const out = await exec(root, 'convert');
        const ok = unmatched(out).length === 0 && !out.lines.some((l) => l.startsWith('CONVERT-MARK')) && !out.lines.some((l) => l.startsWith('CONVERT-AMBIGUOUS')) && /DS-CARD default/.test(copies(out));
        const clean = ok && sum(await exec(root, 'check', '--release')) === OK(1) && sum(await exec(root, 'convert')) === `0 ${SUMMARY(0, 0, 0, 0)}`;
        if (!clean) { bad++; if (first === '') first = `${mask}: ${JSON.stringify(out.lines)}`; }
      }
      check(`UI-WEB-517 UI-WEB-514 ${label}: every one of the ${1 << slots.length} ways to fill the slots gives a copy that converts, passes check --release and converts to a no-op`, bad === 0, first);
    };
    const T = (t) => ({ t });
    const S = (s) => ({ s });
    const P = (k) => ({ e: `<p class="f${k}">F${k}</p>` });
    // The two samples of the report: a text before two slots side by side, and a text on both sides of them (the space or the line break before each slot).
    await tryAll('a text before two slots side by side', [T('Note'), S('s1'), S('s2')], ' ', ['em']);
    await tryAll('a text on both sides of two slots side by side', [T('w0'), S('s0'), S('s1'), T('w3')], '\n  ', ['em', 'span']);
    await tryAll('a heading, a text, three slots side by side and a text', [P(0), T('Note'), S('a'), S('b'), S('c'), T('tail')], ' ', ['p', 'em', 'footer']);
    await tryAll('slots, a text between them and a fixed element after', [S('a'), T('mid'), S('b'), S('c'), P(1)], '\n  ', ['p', 'p', 'em']);
    await tryAll('a slot, a text, a slot between two texts', [S('a'), T('w3'), S('b'), T('w5')], '\n  ', ['i', 'p']);
    await tryAll('a text, a slot between two texts, a text, a slot', [T('w0'), S('a'), T('w2'), P(3), S('b')], ' ', ['i', 'em']);
    await tryAll('a chain of two slots between two texts, a slot after', [T('w3'), S('a'), S('b'), T('w5'), S('c')], '\n  ', ['i', 'p', 'em']);
    await tryAll('a slot first and a slot last around texts', [S('a'), T('one'), S('b'), T('two'), S('c')], ' ', ['em', 'p', 'span']);
    // The exact copy and instance of the first report, none/first/second/both filled (UI-WEB-517, UI-WEB-518).
    const note = [T('Note'), S('s1'), S('s2')];
    const noteSample = `<article data-ds="DS-CARD@1" class="card">${render(note, ' ', null)}\n</article>\n`;
    for (const [what, filledBy, recorded] of [
      ['none filled', {}, {}],
      ['both filled', { s1: fillerOf('em', 's1', false), s2: fillerOf('p', 's2', false) }, { s1: fillerOf('em', 's1', true), s2: fillerOf('p', 's2', true) }],
    ]) {
      const root = project(card({ default: noteSample }), { [PAGE]: onPage(wrap(render(note, ' ', filledBy), false)) });
      await exec(root, 'convert');
      eq(`UI-WEB-518 UI-WEB-204 a text before two slots side by side, ${what}: convert writes the records and nothing else`, wrote(onPage(wrap(render(note, ' ', recorded), true))), read(root, PAGE));
    }
    // Seeded differential: random samples of up to 5 slots with texts and fixed elements, every way to fill them (UI-WEB-517).
    let seed = 20261214;
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let round = 0; round < 6; round++) {
      const parts = [];
      let slots = 0;
      let texts = 0;
      for (let k = 0, len = 4 + rnd(4); k < len; k++) {
        const kind = rnd(3);
        if (kind === 0 && slots < 4) parts.push(S(`s${slots++}`));
        else if (kind === 1 && (parts.length === 0 || parts[parts.length - 1].t === undefined)) parts.push(T(`w${texts++}`));
        else parts.push(P(k));
      }
      if (slots === 0) parts.push(S('s9'));
      await tryAll(`random sample ${round} (${parts.map((q) => (q.s !== undefined ? 'S' : q.t !== undefined ? 'T' : 'P')).join('')})`, parts, rnd(2) === 0 ? ' ' : '\n  ', ['em', 'p', 'span'].slice(rnd(2)));
    }
  }

  // ---- UI-WEB-517, UI-WEB-514: an empty slot between two texts joins them, so it removes two nodes, and a copy that holds it matches ---------------------------
  {
    const H = '<article data-ds="DS-CARD@1" class="card">';
    const TPs = (n) => `<template data-ds-slot="${n}"></template>`;
    const FI = '<i class="m">x</i>';
    const rec = (n) => `<i class="m" data-ds-slot="${n}">x</i>`;
    const wrap = (inner) => `${H}\n  <h3>Title</h3>${inner}\n</article>`;
    const p2 = ' <p class="f0">x</p>\n  <p class="f1">x</p>';
    const cases = [
      ['a slot filled, a text, an empty slot between two texts', `\n  ${TPs('s0')}\n  w3\n  ${TPs('s1')}\n  w5`, `\n  ${FI}\n  w3\n  w5`, `\n  ${rec('s0')}\n  w3\n  w5`],
      ['one slot between two texts, empty', '\n  w3\n  TPs\n  w5', '\n  w3\n  w5', '\n  w3\n  w5'],
      ['one slot between two texts, filled', '\n  w3\n  TPs\n  w5', `\n  w3\n  ${FI}\n  w5`, `\n  w3\n  ${rec('s1')}\n  w5`],
      ['a slot filled and an empty one side by side, then a text', `\n  ${TPs('s0')}\n  ${TPs('s1')}\n  w5`, `\n  ${FI}\n  w5`, `\n  ${rec('s1')}\n  w5`],
      ['the first slot empty, a text, an empty slot between two texts', `\n  ${TPs('s0')}\n  w3\n  ${TPs('s1')}\n  w5`, '\n  w3\n  w5', '\n  w3\n  w5'],
      ['fixed elements, a slot filled, a text, an empty slot between two texts', `${p2}\n  ${TPs('s0')}\n  w3\n  ${TPs('s1')}\n  w5`, `${p2}\n  ${FI}\n  w3\n  w5`, `${p2}\n  ${rec('s0')}\n  w3\n  w5`],
    ];
    for (const [what, sampleInner, copyInner, instInner] of cases) {
      const sampleText = `${wrap(sampleInner.replace('TPs', TPs('s1')))}\n`;
      const root = project(card({ default: sampleText }), { [PAGE]: onPage(wrap(copyInner)) });
      const before = read(root, SAMPLE('card'));
      const out = await exec(root, 'convert');
      check(`UI-WEB-517 UI-WEB-514 ${what}: the copy matches the state, with no mark inferred and the sample unchanged`, unmatched(out).length === 0 && /DS-CARD default/.test(copies(out)) && !out.lines.some((l) => l.startsWith('CONVERT-MARK')) && read(root, SAMPLE('card')) === before, JSON.stringify(out.lines));
      const written = read(root, PAGE);
      check(`UI-WEB-518 UI-WEB-204 ${what}: the instance holds the record of each slot that stands, and passes check --release`, written.includes(wrote(wrap(instInner).replace('<article ', '<article ').replace(' class="card">', ' class="card" data-ds-state="default">'))) && sum(await exec(root, 'check', '--release')) === OK(1), written);
    }
  }

  finish('ui-web-embed template slot (an empty template with a slot name is a node slot with no default: an instance fills it with one element or nothing, refresh keeps the fill, check reports no drift, convert writes the record or nothing, the neutral form keeps it, in every kind of fill, no new finding, the text the Designer reads)');
})();
