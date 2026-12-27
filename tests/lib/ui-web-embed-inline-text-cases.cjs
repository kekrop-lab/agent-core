// tests/lib/ui-web-embed-inline-text-cases.cjs -- the cases of tests/ui-web-embed-inline-text.test.sh for a listed text that may hold phrasing markup
// (Task #1461; facts UI-WEB-656 to UI-WEB-664, UI-DSG-148, UI-DSG-149 and the facts they edit): `data-ds-text-inline="<name>"` in the element's own sample. The
// fixture is a project of neutral elements (a note that marks its text inline, a tag, a card that nests the note, a wrap that nests the card, a box and a panel
// that closes its slot around a note, a page), a screen and a layout; no Storybook, no browser. The command runs in process. Node core only.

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
const SCREEN_DIR = 'src/features/main/screens/home';
const SCREEN = `${SCREEN_DIR}/design/samples/default.html`;
const LAYOUT_DIR = 'src/app/layouts/main';
const LAYOUT = `${LAYOUT_DIR}/design/samples/default.html`;

const INL = ' data-ds-text-inline="text-1"';
const noteSample = (attr = INL, content = 'Quantity', cls = 'note') => `<p data-ds="DS-NOTE@1" class="${cls}" data-ds-text="text-1"${attr}>${content}</p>\n`;
const note = (content, listed = true, cls = 'note') => `<p data-ds="DS-NOTE@1" class="${cls}" data-ds-state="default"${listed ? ' data-ds-text="text-1"' : ''}>${content}</p>`;
const TAG = '<b data-ds="DS-TAG@1" class="tag" data-ds-text="label">Tag</b>\n';
const tag = (label) => `<b data-ds="DS-TAG@1" class="tag" data-ds-state="default" data-ds-text="label">${label}</b>`;
// The card nests the note outside every fill and takes its text (UI-WEB-330); the wrap nests the card.
const CARD = `<article data-ds="DS-CARD@1" class="card">\n  ${note('Card text')}\n</article>\n`;
const card = (inner) => `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  ${inner}\n</article>`;
const WRAP = `<div data-ds="DS-WRAP@1" class="wrap">\n  ${card(note('Card text'))}\n</div>\n`;
const wrap = (inner) => `<div data-ds="DS-WRAP@1" class="wrap" data-ds-state="default">\n  ${card(inner)}\n</div>`;
const BOX = '<div data-ds="DS-BOX@1" class="box"><div class="box__body" data-ds-slot="body">Empty</div></div>\n';
const closedBox = (inner) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">${inner}</div></div>`;
const PANEL = `<section data-ds="DS-PANEL@1" class="panel">\n  ${closedBox(note('Panel text'))}\n</section>\n`;
const panel = (inner) => `<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  ${closedBox(inner)}\n</section>`;
const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';
const onPage = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
const MARKUP = '<strong>Weapon:</strong> <span>Simple melee</span>';

function passport(id, dir, states) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}

// `states` maps an element directory to {state: text} and replaces the single default sample; `files` adds or replaces files.
function project(states = {}, files = {}) {
  const root = tmp('ui-web-embed-inline-text');
  const all = { note: noteSample(), tag: TAG, card: CARD, wrap: WRAP, box: BOX, panel: PANEL, page: PAGE_SAMPLE };
  for (const [dir, sample] of Object.entries(all)) {
    const own = states[dir] || { default: sample };
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(`DS-${dir.toUpperCase()}`, DIR(dir), Object.keys(own)));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    for (const [name, text] of Object.entries(own)) put(root, SAMPLE(dir, name), text);
  }
  put(root, `${SCREEN_DIR}/design/home.json`, { level: 'screen', route: '/', layout: 'main', builtFrom: ['DS-PAGE'], states: [{ name: 'default', sample: SCREEN }] });
  put(root, SCREEN, '<div class="screen__row"><i>x</i></div>\n');
  put(root, `${LAYOUT_DIR}/design/main.json`, { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: LAYOUT }] });
  put(root, LAYOUT, '<div class="layout__side"><i>x</i></div>\n');
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(files)) put(root, rel, content);
  return root;
}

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
const findings = (r) => `${r.code} ${r.lines.filter((l) => !l.startsWith('ui-web-embed:')).join('|')}`;
const lines = (r, start) => r.lines.filter((l) => l.startsWith(start)).join('|');

(async () => {
  // ---- UI-WEB-656, UI-WEB-658, UI-WEB-661: the smallest case of the issue -------------------------------------------------------------------------
  {
    const written = onPage(note(MARKUP), note('Plain'), note('Quantity', false));
    const root = project({}, { [PAGE]: written });
    eq('UI-WEB-656 UI-WEB-661 a copy with phrasing content in an inline text is clean for check', '0 ', findings(await exec(root, 'check')));
    eq('UI-WEB-661 UI-WEB-658 refresh leaves the file byte for byte, a plain copy included', `0 |${written}`, `${findings(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    const without = project({ note: { default: noteSample('') } }, { [PAGE]: onPage(note(MARKUP)) });
    eq('UI-WEB-656 UI-WEB-174 without the attribute the same copy is EMBED-NO-TARGET', `1 EMBED-NO-TARGET ${PAGE}:3 DS-NOTE default text-1`, lines(await exec(without, 'check'), 'EMBED-NO-TARGET') && `1 ${lines(await exec(without, 'check'), 'EMBED-NO-TARGET')}`);

    const stale = project({ note: { default: noteSample(INL, 'Quantity', 'note note--new') } }, { [PAGE]: onPage(note(MARKUP), note('gone', false)) });
    eq('UI-WEB-661 UI-WEB-161 another attribute of the node is drift', `1 EMBED-DRIFT ${PAGE}:3 DS-NOTE default|EMBED-DRIFT ${PAGE}:4 DS-NOTE default`, `1 ${lines(await exec(stale, 'check'), `EMBED-DRIFT ${PAGE}`)}`);
    await exec(stale, 'refresh');
    eq('UI-WEB-661 refresh writes the attribute of the sample, keeps the markup and gives an unlisted entry the default, never the attribute (UI-WEB-658)', onPage(note(MARKUP, true, 'note note--new'), note('Quantity', false, 'note note--new')), read(stale, PAGE));

    // The default content of the sample may be phrasing markup, and a plain instance takes it.
    const marked = project({ note: { default: noteSample(INL, '<em>Count</em>') } }, { [PAGE]: onPage(note('old', false)) });
    await exec(marked, 'refresh');
    eq('UI-WEB-656 UI-WEB-658 the default markup of the sample is written into an instance that lists nothing', onPage(note('<em>Count</em>', false)), read(marked, PAGE));
  }

  // ---- UI-WEB-659, UI-WEB-660: the allowed elements ---------------------------------------------------------------------------------------------
  {
    const ok = onPage(note('a <!-- c --> <br> <x-icon><div>own</div></x-icon> < <svg><path d="M0"/></svg> <SPAN class="y" data-ds-text="zz" data-ds-slot="q">s</SPAN>'));
    const x = project({}, { [PAGE]: ok });
    // The content of a custom element is judged too: a div there is refused.
    eq('UI-WEB-659 UI-WEB-660 a block element at any depth is EMBED-INLINE-CONTENT naming the first one', `1 EMBED-INLINE-CONTENT ${PAGE}:3 DS-NOTE default text-1 div`, findings(await exec(x, 'check')));
    const clean = onPage(note(ok.includes('<x-icon>') ? 'a <!-- c --> <br> <x-icon><i>own</i></x-icon> < <svg><path d="M0"/></svg> <SPAN class="y" data-ds-text="zz" data-ds-slot="q">s</SPAN>' : ''));
    const y = project({}, { [PAGE]: clean });
    eq('UI-WEB-659 UI-WEB-656 comments, custom elements, svg content and the data-ds attributes of the inner elements are the copy\'s own', `0 |${clean}`, `${findings(await exec(y, 'refresh'))}|${read(y, PAGE)}`);
    for (const [markup, name] of [['<div>x</div>', 'div'], ['<i><table></table></i>', 'table'], ['<script></script>', 'script'], ['<style></style>', 'style'], ['<template></template>', 'template'], ['<ul></ul>', 'ul'], ['<h2>x</h2>', 'h2']]) {
      const bad = onPage(note(markup));
      const root = project({}, { [PAGE]: bad });
      eq(`UI-WEB-660 ${name} is refused by check and refresh and the instance is left as it is`, `1 EMBED-INLINE-CONTENT ${PAGE}:3 DS-NOTE default text-1 ${name}|1 EMBED-INLINE-CONTENT ${PAGE}:3 DS-NOTE default text-1 ${name}|${bad}`, `${findings(await exec(root, 'check'))}|${findings(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    }
    const unlisted = project({}, { [PAGE]: onPage(note('<div>x</div>', false)) });
    eq('UI-WEB-660 an unlisted entry is no finding: it takes the default', `0 |${onPage(note('Quantity', false))}`, `${findings(await exec(unlisted, 'refresh'))}|${read(unlisted, PAGE)}`);
    const inSample = project({ note: { default: noteSample(INL, '<div>x</div>') } }, { [PAGE]: onPage(note('a')) });
    eq('UI-WEB-660 UI-WEB-182 a block element in the default content makes the sample unusable, with the entry and the element named', `1 EMBED-SOURCE-UNPARSABLE ${PAGE}:3 DS-NOTE default ${SAMPLE('note')} mark rule broken: entry "text-1" holds <div>, which is not phrasing content`, `1 ${lines(await exec(inSample, 'check'), `EMBED-SOURCE-UNPARSABLE ${PAGE}`)}`);
  }

  // ---- UI-WEB-659, UI-WEB-661: an instance inside the content ------------------------------------------------------------------------------------
  {
    const stale = '<b data-ds="DS-TAG@1" class="tag" data-ds-state="default">Old</b>';
    const root = project({}, { [PAGE]: onPage(note(`see ${stale}`)) });
    eq('UI-WEB-661 an instance inside the content is judged on its own, and the outer one is no drift', `1 EMBED-DRIFT ${PAGE}:3 DS-TAG default`, findings(await exec(root, 'check')));
    await exec(root, 'refresh');
    const fresh = onPage(note('see <b data-ds="DS-TAG@1" class="tag" data-ds-state="default">Tag</b>'));
    eq('UI-WEB-661 refresh rewrites it and keeps the rest; a second run changes nothing', `${fresh}|0 |${fresh}`, `${read(root, PAGE)}|${findings(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    const both = project({ note: { default: noteSample(INL, 'Quantity', 'note new') } }, { [PAGE]: onPage(note(`see ${stale}`)) });
    await exec(both, 'refresh');
    eq('UI-WEB-661 a drifted outer instance keeps the content with its instance refreshed', onPage(note('see <b data-ds="DS-TAG@1" class="tag" data-ds-state="default">Tag</b>', true, 'note new')), read(both, PAGE));
    eq('UI-WEB-661 --only of the inner element reaches it through the outer one', `1 EMBED-DRIFT ${PAGE}:3 DS-TAG default`, findings(await exec(project({}, { [PAGE]: onPage(note(`see ${stale}`)) }), 'check', '--only', 'DS-TAG')));
  }

  // ---- UI-WEB-657: the refused forms -------------------------------------------------------------------------------------------------------------
  {
    const NOT_OWN = 'not on the own markup of an element sample';
    const NO_ENTRY = 'no content entry of that name on the node';
    const T = (rel, line, name, why) => `EMBED-TEXT-INLINE ${rel}:${line} ${name} ${why}`;
    for (const [label, attr, name] of [['another name', ' data-ds-text-inline="text-2"', 'text-2'], ['an empty value', ' data-ds-text-inline', '-'], ['an attribute entry', ' data-ds-text-inline="text-1@title"', 'text-1@title']]) {
      const root = project({ note: { default: noteSample(attr) } }, { [PAGE]: onPage(note('a')) });
      const r = await exec(root, 'check');
      eq(`UI-WEB-657 ${label}: one line naming the file and the line`, T(SAMPLE('note'), 1, name, NO_ENTRY), lines(r, `EMBED-TEXT-INLINE ${SAMPLE('note')}`));
      check(`UI-WEB-657 ${label}: each instance that reaches the sample is EMBED-SOURCE-UNPARSABLE`, r.code === 1 && lines(r, `EMBED-SOURCE-UNPARSABLE ${PAGE}`).includes(`inline text refused: ${NO_ENTRY}`), sum(r));
      await exec(root, 'refresh');
      eq(`UI-WEB-657 ${label}: refresh leaves the sample file`, noteSample(attr), read(root, SAMPLE('note')));
    }
    const screen = `<div class="screen__row"${INL}><i${INL}>x</i></div>\n${note('a').replace('data-ds-text="text-1"', `data-ds-text="text-1"${INL}`)}\n`;
    const root = project({}, { [SCREEN]: screen });
    const r = await exec(root, 'refresh');
    eq('UI-WEB-657 a screen and a copy are no own markup of an element sample; one line each, the file left as it is', `${[1, 1, 2].map((l) => T(SCREEN, l, 'text-1', NOT_OWN)).join('|')}|${screen}`, `${lines(r, 'EMBED-TEXT-INLINE')}|${read(root, SCREEN)}`);
    const nested = project({ card: { default: `<article data-ds="DS-CARD@1" class="card">\n  ${note('x').replace('data-ds-text="text-1"', `data-ds-text="text-1"${INL}`)}\n</article>\n` } });
    eq('UI-WEB-657 a nested instance in a sample is refused', T(SAMPLE('card'), 2, 'text-1', NOT_OWN), lines(await exec(nested, 'check'), 'EMBED-TEXT-INLINE'));
  }

  // ---- UI-WEB-662: passed through composites ------------------------------------------------------------------------------------------------------
  {
    const written = onPage(card(note(MARKUP)), wrap(note(MARKUP)), panel(note(MARKUP)));
    const root = project({}, { [PAGE]: written });
    eq('UI-WEB-662 a composite, a composite of a composite and a closed fill take the permission from the nested element; no sample of theirs is written', `0 |0 |${written}|${CARD}|${WRAP}|${PANEL}`,
      `${findings(await exec(root, 'check'))}|${findings(await exec(root, 'refresh'))}|${read(root, PAGE)}|${read(root, SAMPLE('card'))}|${read(root, SAMPLE('wrap'))}|${read(root, SAMPLE('panel'))}`);
    const without = project({ note: { default: noteSample('') } }, { [PAGE]: written });
    const r = await exec(without, 'check');
    eq('UI-WEB-662 UI-WEB-174 without the permission of the nested element the composites hold text only', 'DS-CARD|DS-NOTE|DS-WRAP', [...new Set(r.lines.filter((l) => /^EMBED-(NO-TARGET|DRIFT) /.test(l) && l.includes(PAGE)).map((l) => l.split(' ')[2]))].sort().join('|'));
    const block = project({}, { [PAGE]: onPage(wrap(note('<div>x</div>')), panel(note('<div>x</div>'))) });
    eq('UI-WEB-660 UI-WEB-662 a block element there is EMBED-INLINE-CONTENT at the composite', `1 EMBED-INLINE-CONTENT ${PAGE}:3 DS-WRAP default text-1 div|EMBED-INLINE-CONTENT ${PAGE}:8 DS-PANEL default text-1 div`, findings(await exec(block, 'check')));

    // The sample of a composite may hold markup there, and its instances take it as the default or as their own.
    const cardSample = `<article data-ds="DS-CARD@1" class="card">\n  ${note('<em>Card</em>')}\n</article>\n`;
    const panelSample = PANEL.replace('Panel text', '<em>Panel</em>');
    const own = project({ card: { default: cardSample }, wrap: { default: WRAP.replace('Card text', '<em>Card</em>') }, panel: { default: panelSample } }, { [PAGE]: onPage(card(note('x', false)), wrap(note('y', false)), panel(note('z', false))) });
    eq('UI-WEB-662 the sample of the composite may hold markup at the node', '', (await exec(own, 'check')).lines.filter((l) => l.includes('UNPARSABLE')).join('|'));
    await exec(own, 'refresh');
    eq('UI-WEB-662 UI-WEB-658 and no expansion carries the attribute', onPage(card(note('<em>Card</em>')), wrap(note('<em>Card</em>')), panel(note('<em>Panel</em>'))), read(own, PAGE));
    eq('UI-WEB-662 UI-WEB-658 the composite samples stay as they were written', `${cardSample}|${panelSample}`, `${read(own, SAMPLE('card'))}|${read(own, SAMPLE('panel'))}`);

    // An instance inside the content at a closed fill is refreshed with it.
    const inner = project({}, { [PAGE]: onPage(panel(note('<b data-ds="DS-TAG@1" class="tag" data-ds-state="default">Old</b>'))) });
    await exec(inner, 'refresh');
    eq('UI-WEB-661 UI-WEB-662 an instance in the content at a closed fill is refreshed', onPage(panel(note('<b data-ds="DS-TAG@1" class="tag" data-ds-state="default">Tag</b>'))), read(inner, PAGE));
  }

  // ---- UI-WEB-663: states -----------------------------------------------------------------------------------------------------------------------
  {
    const same = project({ note: { default: noteSample(), alt: noteSample(INL, '<em>Other</em>') } });
    eq('UI-WEB-663 two states that differ only in the content of an inline text are indistinct', `EMBED-STATE-INDISTINCT ${SAMPLE('note', 'alt')}:1 DS-NOTE default alt`, lines(await exec(same, 'check'), 'EMBED-STATE'));
    const states = { default: noteSample('', 'Quantity'), rich: noteSample(INL, 'Quantity', 'note'), big: noteSample('', 'Quantity', 'note big') };
    const combined = (content) => `<p data-ds="DS-NOTE@1" class="note big" data-ds-state="rich big" data-ds-text="text-1">${content}</p>`;
    const root = project({ note: states }, { [PAGE]: onPage(combined(MARKUP)) });
    eq('UI-WEB-663 a state that adds the attribute gives the permission to a combination', `0 |${onPage(combined(MARKUP))}`, `${findings(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    const plain = project({ note: states }, { [PAGE]: onPage(note(MARKUP)) });
    check('UI-WEB-663 a state without it holds text only', lines(await exec(plain, 'check'), 'EMBED-NO-TARGET') !== '');
  }

  // ---- UI-WEB-664: convert ------------------------------------------------------------------------------------------------------------------------
  {
    const copy = (content, cls = 'note') => `<p data-ds="DS-NOTE@1" class="${cls}">${content}</p>`;
    const root = project({}, { [PAGE]: onPage(copy(MARKUP), copy('Quantity'), copy('<em>a</em>\n  text'), copy('see <b data-ds="DS-TAG@1" class="tag">Hi</b>')) });
    const r = await exec(root, 'convert');
    eq('UI-WEB-664 convert matches copies with phrasing content and lists the entry', onPage(note(MARKUP), note('Quantity', false), note('<em>a</em>\n  text'), note(`see ${tag('Hi')}`)), read(root, PAGE));
    eq('UI-WEB-664 nothing unmatched', '', lines(r, 'CONVERT-UNMATCHED'));
    eq('UI-WEB-664 convert writes the attribute into no sample', noteSample(), read(root, SAMPLE('note')));
    eq('UI-WEB-664 and the result is clean for check', '0 ', findings(await exec(root, 'check')));
    const block = project({}, { [PAGE]: onPage(copy('<div>x</div>')) });
    check('UI-WEB-664 a copy with any other element does not match', lines(await exec(block, 'convert'), 'CONVERT-UNMATCHED').includes('element div'), sum(await exec(block, 'convert')));
    const comp = project({}, { [PAGE]: onPage(`<article data-ds="DS-CARD@1" class="card">\n  ${copy(MARKUP)}\n</article>`, `<section data-ds="DS-PANEL@1" class="panel">\n  <div data-ds="DS-BOX@1" class="box"><div class="box__body">${copy(MARKUP)}</div></div>\n</section>`) });
    await exec(comp, 'convert');
    eq('UI-WEB-664 UI-WEB-662 a composite copy with phrasing content at a passed-through node matches, a closed fill too', onPage(card(note(MARKUP)), panel(note(MARKUP))), read(comp, PAGE));
    const marked = project({ note: { default: noteSample('') } }, { [PAGE]: onPage(copy(MARKUP)) });
    check('UI-WEB-664 UI-WEB-213 without the attribute in any sample the copy does not become an instance with a text', !read(marked, PAGE).includes('data-ds-state') && (await exec(marked, 'convert')).code !== 2);
    const sampleBad = project({ note: { default: noteSample(' data-ds-text-inline="nope"') } }, { [PAGE]: onPage(copy('a')) });
    check('UI-WEB-657 convert prints the sample as unusable with the reason', lines(await exec(sampleBad, 'convert'), 'CONVERT-UNMATCHED').includes('sample unusable: inline text refused: no content entry of that name on the node'));
  }

  // ---- UI-WEB-153, UI-WEB-181, UI-WEB-432, UI-WEB-436: the rewrite of a composite keeps a nested instance that has a finding ----------------------
  {
    // The panel sample has another class than the instance, so the panel is rewritten around the node it keeps.
    const newPanel = PANEL.replace('class="panel"', 'class="panel panel--new"');
    const was = (inner) => panel(inner);
    const now = (inner) => was(inner).replace('class="panel"', 'class="panel panel--new"');
    for (const [label, inner, finding, attr] of [
      ['EMBED-NO-TARGET', note('<em>mine</em>'), 'EMBED-NO-TARGET', ''],
      ['EMBED-UNKNOWN-STATE', note('<em>mine</em>').replace('"default"', '"nope"'), 'EMBED-UNKNOWN-STATE', ''],
    ]) {
      const root = project({ note: { default: noteSample(attr) }, panel: { default: newPanel } }, { [PAGE]: onPage(was(inner)) });
      const r = await exec(root, 'refresh');
      check(`UI-WEB-153 UI-WEB-181 ${label}: the finding is printed`, r.code === 1 && lines(r, finding) !== '', sum(r));
      eq(`UI-WEB-153 UI-WEB-181 UI-WEB-432 UI-WEB-436 ${label}: the rest of the composite is written and the nested instance keeps its bytes`, onPage(now(inner)), read(root, PAGE));
      await exec(root, 'refresh');
      eq(`UI-WEB-155 ${label}: a second run writes nothing`, onPage(now(inner)), read(root, PAGE));
      eq(`UI-WEB-161 UI-WEB-432 ${label}: check reports no drift of the composite, which refresh does not write`, '', lines(await exec(root, 'check'), `EMBED-DRIFT ${PAGE}`));
    }
    // A block element where the nested element permits phrasing content is a finding of the composite as well (UI-WEB-660), which leaves all of it.
    const blocked = onPage(was(note('<div>mine</div>')));
    const both = project({ panel: { default: newPanel } }, { [PAGE]: blocked });
    eq('UI-WEB-153 UI-WEB-660 EMBED-INLINE-CONTENT names the composite alone, and nothing inside it is written', `1|${blocked}`, `${(await exec(both, 'refresh')).lines.filter((l) => l.startsWith('EMBED-INLINE-CONTENT ')).length}|${read(both, PAGE)}`);
    // The nested node cannot be found in the new fill, so the composite is not written at all.
    const moved = `<section data-ds="DS-PANEL@1" class="panel panel--new">\n  ${closedBox(`<i>new</i>${note('Panel text')}`)}\n</section>\n`;
    const written = onPage(was(note('<em>mine</em>')));
    const root = project({ note: { default: noteSample('') }, panel: { default: moved } }, { [PAGE]: written });
    await exec(root, 'refresh');
    eq('UI-WEB-153 a composite that cannot be written around the nested instance is left as it is', written, read(root, PAGE));
  }

  // ---- UI-WEB-664, UI-WEB-662: convert with several states and inserted nodes ----------------------------------------------------------------------
  {
    const copy = (content, cls) => `<p data-ds="DS-NOTE@1" class="${cls}">${content}</p>`;
    const conv = async (states, written) => {
      const root = project({ note: states }, { [PAGE]: onPage(written) });
      const r = await exec(root, 'convert');
      return { root, text: read(root, PAGE), r, check: lines(await exec(root, 'check'), `EMBED-DRIFT ${PAGE}`) };
    };
    const made = (state, cls, content) => `<p data-ds="DS-NOTE@1" class="${cls}" data-ds-state="${state}" data-ds-text="text-1">${content}</p>`;
    const two = await conv({ default: noteSample(), big: noteSample(INL, 'Quantity', 'note big'), wide: noteSample(INL, 'Quantity', 'note wide') }, copy(MARKUP, 'note big wide'));
    eq('UI-WEB-664 a copy with phrasing content matches a set of two states', `${onPage(made('big wide', 'note big wide', MARKUP))}|`, `${two.text}|${two.check}`);
    // The composites of the fixture nest the plain note, so only the page lines are read here and below.
    const adds = await conv({ default: noteSample(''), rich: noteSample(INL, 'Quantity', 'note rich'), big: noteSample('', 'Quantity', 'note big') }, copy(MARKUP, 'note big rich'));
    eq('UI-WEB-664 UI-WEB-663 a state that adds the attribute gives the permission to the set the copy matches', `${onPage(made('rich big', 'note rich big', MARKUP))}|`, `${adds.text}|${adds.check}`);
    const box = (content, icon = '') => `<div data-ds="DS-NOTE@1" class="note"><span data-ds-text="text-1"${INL}>${content}</span>${icon}</div>\n`;
    const inserted = await conv({ default: box('Quantity'), iconed: box('Quantity', '<i class="ic"></i>').replace('class="note"', 'class="note iconed"'), big: box('Quantity').replace('class="note"', 'class="note big"') },
      `<div data-ds="DS-NOTE@1" class="note iconed big"><span>${MARKUP}</span><i class="ic"></i></div>`);
    check('UI-WEB-664 UI-WEB-458 a copy with phrasing content beside an inserted node matches the set of states', inserted.text.includes('data-ds-state="iconed big"') && inserted.text.includes(MARKUP) && inserted.check === '', `${inserted.text}|${sum(inserted.r)}|${inserted.check}`);
  }

  // ---- UI-WEB-662, UI-WEB-270: the composer of the combination pictures takes the permission as check does -----------------------------------------
  {
    const { createComposer } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-combination.cjs'));
    const { readPalette } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));
    const page = (body) => `<!doctype html>\n<html><head><title>t</title></head><body>\n${body}</body></html>\n`;
    const compose = (states, id) => {
      const root = project(states);
      // The base of an element is its first state.
      const file = `${DIR(id)}/design/${id}.json`;
      put(root, file, { ...JSON.parse(read(root, file)), base: 'default' });
      return createComposer(root, readPalette(root).elements)(`DS-${id.toUpperCase()}`, Object.keys(states[id]).slice(1));
    };
    const noteStates = (attr, content = 'Quantity') => ({ default: page(noteSample(attr, content)), big: page(noteSample(attr, content, 'note big')), wide: page(noteSample(attr, content, 'note wide')) });
    const own = compose({ note: noteStates(INL, '<em>Count</em>') }, 'note');
    check('UI-WEB-662 UI-WEB-270 a combination of an element with an inline text is composed', own.refused === undefined && own.html.includes('note big wide') && own.html.includes('<em>Count</em>'), own.refused);
    const inner = `  ${note('<strong>x</strong>')}\n`;
    const cardState = (cls) => page(`<article data-ds="DS-CARD@1" class="${cls}">\n${inner}</article>\n`);
    const cards = { default: cardState('card'), big: cardState('card big'), wide: cardState('card wide') };
    const passed = compose({ note: noteStates(INL), card: cards }, 'card');
    check('UI-WEB-662 UI-WEB-270 a composite combination holds markup at the passed-through node where the nested element permits it', passed.refused === undefined && passed.html.includes('<strong>x</strong>') && passed.html.includes('card big wide'), passed.refused);
    // The attribute on another element gives the composite nothing.
    const other = compose({ note: noteStates(''), tag: { default: TAG.replace('data-ds-text="label"', 'data-ds-text="label" data-ds-text-inline="label"') }, card: cards }, 'card');
    check('UI-WEB-662 UI-WEB-270 without the permission of the nested element the combination is refused', /^EMBED-SOURCE-UNPARSABLE DS-CARD big,wide /.test(String(other.refused)), other.refused);
    // What lies in the permitted content is opaque: no mark rule is broken by it.
    const opaque = `  ${note('<span data-ds-text="a@title b@title" title="t">v</span>')}\n`;
    const quiet = compose({ note: noteStates(INL), card: { default: cards.default.replace(inner, opaque), big: cards.big.replace(inner, opaque), wide: cards.wide.replace(inner, opaque) } }, 'card');
    check('UI-WEB-662 UI-WEB-656 UI-WEB-270 the composer does not read marks inside the permitted content', quiet.refused === undefined && quiet.html.includes('title="t">v</span>'), quiet.refused);
  }

  // ---- UI-WEB-274, UI-BRD-88, UI-WEB-662: the composer draws the files as they hold their samples; the attribute gives a permission and no more -------
  {
    const { createComposer } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-combination.cjs'));
    const { readPalette } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));
    const page = (body) => `<!doctype html>\n<html><head><title>t</title></head><body>\n${body}</body></html>\n`;
    const three = (of) => ({ default: page(of('')), big: page(of(' big')), wide: page(of(' wide')) });
    const notes = (attr, cls = 'note') => three((more) => noteSample(attr, 'Quantity', `${cls}${more}`));
    const cards = (inner) => three((more) => `<article data-ds="DS-CARD@1" class="card${more}">\n  ${inner}\n</article>\n`);
    // An element that takes no part in any combination below.
    const bystander = (attr) => ({ default: TAG.replace('data-ds-text="label"', `data-ds-text="label"${attr}`) });
    // Every combination of the states of each element named, as `html` or the refusal, with the folder of the project left out.
    const drawn = (states, ids) => {
      const root = project(states);
      for (const id of ids) {
        const file = `${DIR(id)}/design/${id}.json`;
        put(root, file, { ...JSON.parse(read(root, file)), base: 'default' });
      }
      const composer = createComposer(root, readPalette(root).elements);
      const out = [];
      for (const id of ids) {
        for (const names of [['big'], ['wide'], ['big', 'wide']]) {
          const r = composer(`DS-${id.toUpperCase()}`, names, (sample) => sample);
          out.push(r.refused === undefined ? `${r.sample}\n${r.html}` : r.refused);
        }
      }
      return out.join('\n');
    };
    const inst = (attrs, content = 'Card text', cls = 'note') => `<p data-ds="DS-NOTE@1" class="${cls}" data-ds-state="default" data-ds-text="text-1"${attrs}>${content}</p>`;
    const tagged = '<b data-ds="DS-TAG@1" class="tag" data-ds-state="default" data-ds-text="label">Tag</b>';
    const closed = (inner) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">${inner}</div></div>`;
    const files = {
      'the file as the nested element writes it': inst(''),
      'a nested instance behind its element': inst('', 'Card text', 'note old'),
      'a nested instance with a stray class': inst('', 'Card text', 'note STALE'),
      'a nested instance of an unknown state': inst('').replace('"default"', '"gone"'),
      'markup at a node without permission': inst('', '<strong>x</strong>'),
      'a block element at the node': inst('', '<div>x</div>'),
      'a nested instance in a closed fill': closed(inst('', 'Card text', 'note old')),
      'an unmarked copy': '<p data-ds="DS-NOTE@1" class="note" data-ds-text="text-1">Copy</p>',
      'two nested instances': `${inst('')}\n  ${tagged}`,
    };
    for (const [label, inner] of Object.entries(files)) {
      const without = drawn({ note: notes(''), card: cards(inner), tag: bystander('') }, ['note', 'card']);
      const other = drawn({ note: notes(''), card: cards(inner), tag: bystander(' data-ds-text-inline="label"') }, ['note', 'card']);
      eq(`UI-WEB-274 UI-BRD-88 ${label}: the attribute on an element that takes no part changes no composition and no refusal`, without, other);
    }
    // With the attribute on the nested element a card without markup is drawn as before as well.
    for (const [label, inner] of Object.entries(files).filter(([, inner]) => !inner.includes('<strong>') && !inner.includes('<div>x'))) {
      const without = drawn({ note: notes(''), card: cards(inner) }, ['card']);
      const permitted = drawn({ note: notes(INL), card: cards(inner) }, ['card']);
      eq(`UI-WEB-274 UI-BRD-88 ${label}: the permission of the nested element changes no byte of the card`, without, permitted);
    }
    const behind = drawn({ note: notes(INL, 'note new'), card: cards(inst('')) }, ['card']);
    check('UI-WEB-274 an instance nested in a sample is not expanded again, with the attribute on its element', behind.includes('class="note" data-ds-state') && !behind.includes('note new') && !behind.includes('data-ds-text-inline'), behind);
    const stray = drawn({ note: notes(INL), card: cards(inst('', 'Card text', 'note STALE')) }, ['card']);
    check('UI-WEB-274 a nested instance that check names is drawn as the file holds it', stray.includes('class="note STALE"') && !stray.includes('EMBED-SOURCE-UNPARSABLE'), stray);
    const markup = drawn({ note: notes(INL, 'note new'), card: cards(inst('', '<strong>x</strong>')) }, ['card']);
    check('UI-WEB-662 UI-WEB-274 the permission holds for a file that is behind its nested element', markup.includes('class="note" data-ds-state') && markup.includes('<strong>x</strong>') && !markup.includes('EMBED-'), markup);
  }

  // ---- UI-WEB-656, UI-WEB-664: nothing changes for an instance without the permission because some sample holds the attribute ----------------------
  {
    const bystander = { default: TAG.replace('data-ds-text="label"', 'data-ds-text="label" data-ds-text-inline="label"') };
    // An instance with another state than the sample, inside a text that holds no permission.
    const content = 'see <b data-ds="DS-TAG@1" class="tag old" data-ds-state="default" data-ds-text="label">Tag</b>';
    const written = onPage(note(content));
    const both = async (tag, command, ...extra) => {
      const root = project({ note: { default: noteSample('') }, tag }, { [PAGE]: written });
      const r = await exec(root, command, ...extra);
      return `${r.code} ${r.lines.filter((l) => l.includes(PAGE)).join('|')} ${read(root, PAGE)}`;
    };
    const plain = { default: TAG };
    for (const [command, ...extra] of [['check'], ['refresh'], ['check', '--only', 'DS-TAG'], ['refresh', '--only', 'DS-TAG'], ['convert']]) {
      eq(`UI-WEB-656 UI-WEB-664 ${[command, ...extra].join(' ')}: the attribute on another element changes nothing`, await both(plain, command, ...extra), await both(bystander, command, ...extra));
    }
    const copyInside = onPage(note('see <b data-ds="DS-TAG@1" class="tag">Tag</b>'));
    const convertOf = async (tag) => {
      const root = project({ note: { default: noteSample('') }, tag }, { [PAGE]: copyInside });
      const r = await exec(root, 'convert');
      return `${r.code} ${r.lines.join('|')} ${read(root, PAGE)}`;
    };
    eq('UI-WEB-664 convert: a copy in a text without permission is read as before, whatever another sample holds', await convertOf(plain), await convertOf(bystander));
    // Two states that change one place, and markup at a text that holds no permission: the conflict is judged as without the attribute.
    const states = { default: noteSample(''), big: noteSample('', 'Big', 'note big'), wide: noteSample('', 'Wide', 'note wide') };
    const combined = onPage('<p data-ds="DS-NOTE@1" class="note big wide" data-ds-state="big wide" data-ds-text="text-1"><b>x</b></p>');
    const conflict = async (tag) => sum(await exec(project({ note: states, tag }, { [PAGE]: combined }), 'check', '--only', 'DS-NOTE'));
    eq('UI-WEB-656 a combination with markup at a text without permission is judged as without the attribute', (await conflict(plain)).split('|').filter((l) => l.includes(PAGE)).join('|'), (await conflict(bystander)).split('|').filter((l) => l.includes(PAGE)).join('|'));
  }

  // ---- UI-DSG-148, UI-DSG-149 -------------------------------------------------------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const bullet = style.split('\n').find((l) => l.startsWith('* **A text that holds inline markup: `data-ds-text-inline`.**')) || '';
    check('UI-DSG-148 the Designer is told when to write the attribute, that a plain copy stays, a copy writes nothing new, block content is an error and a composite takes the permission from the nested element',
      ['write `data-ds-text-inline="<name>"` in the element\'s own sample, on the node that lists the content text `<name>`', 'A plain copy stays as it is and a copy writes nothing new', 'Only HTML phrasing content is allowed there', 'A composite takes the permission from the nested element'].every((x) => bullet.includes(x)), bullet);
    check('UI-DSG-148 the text says that such markup needs no data-ds-change', bullet.includes('Such markup needs no `data-ds-change`.'), bullet);
    check('UI-DSG-149 the text says how both findings are cleared', bullet.includes('Clear `EMBED-TEXT-INLINE` by moving the attribute to the node that lists the text, correcting the name or removing it')
      && bullet.includes('clear `EMBED-INLINE-CONTENT` by an inline element or by making the place a slot.'), bullet);
  }

  finish('ui-web-embed inline text (data-ds-text-inline: phrasing markup in a listed text, its refusals, refresh, composites, states, convert)');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
