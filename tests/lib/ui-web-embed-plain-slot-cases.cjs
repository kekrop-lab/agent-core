// tests/lib/ui-web-embed-plain-slot-cases.cjs -- the cases of tests/ui-web-embed.test.sh for a `data-ds-slot` on a plain element inside a closed fill (Task
// #1361; facts UI-WEB-499 to UI-WEB-508, UI-DSG-115 to UI-DSG-118, and the facts they edit, named in the label of each case: UI-WEB-175, UI-WEB-177,
// UI-WEB-333, UI-WEB-399, UI-WEB-400, UI-WEB-427, UI-WEB-430 to UI-WEB-437, UI-WEB-444): the element is a slot of the element whose sample writes it, told by
// its node; an instance fills it with an element that carries the name at that node, `refresh` keeps that fill and writes the rest of the closed fill from
// the sample, `check` reports drift only outside the fills, the neutral form empties it, and `convert` treats its content as a place where a copy may differ
// and writes the content as the fill of the instance. The fixture is a project of neutral elements (a panel that closes the slot of the box it embeds and
// writes a plain element with a slot inside that fill, a box, a tip, a page); no Storybook, no browser. The command runs in process. Node core only.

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
// The box as an instance with its slot closed by the panel (the form `refresh` writes), around `inner`.
const closedBox = (inner) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">${inner}</div></div>`;
const tipInst = (text) => `<a data-ds="DS-TIP@1" class="tip" data-ds-state="default">${text}</a>`;
// The plain element of the sample that is a slot of the panel, and the same element as an instance writes it.
const AREA = '<div class="panel__area" data-ds-slot="area">Default</div>';
const areaOf = (fill) => `<div class="panel__area" data-ds-slot="area">${fill}</div>`;
const DEFAULT_AREA = '<div class="panel__area">Default</div>';
const lead = (t) => `<p class="panel__lead">${t}</p>`;
// The sample of the panel for a state, and an instance of it as it stands on a page (the root record added, as the expansion writes it).
const panelSample = (inner, root = 'panel') => `<section data-ds="DS-PANEL@1" class="${root}">\n  ${closedBox(inner)}\n</section>\n`;
const panelInst = (inner, state = 'default', root = 'panel') => `<section data-ds="DS-PANEL@1" class="${root}" data-ds-state="${state}">\n  ${closedBox(inner)}\n</section>`;
const onPage = (inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  ${inner}\n</main>\n`;
// The copies the same markup comes from: no `data-ds-state`, no record.
const copyPanel = (inner) => `<section data-ds="DS-PANEL@1" class="panel">\n  <div data-ds="DS-BOX@1" class="box"><div class="box__body">${inner}</div></div>\n</section>`;

function passport(id, dir, states, extra = {}) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`], ...extra };
}

// `panelStates` maps a state to the text of its sample; the box, the tip and the page always exist.
function project(panelStates, files = {}, panelExtra = {}) {
  const root = tmp('ui-web-embed-plain-slot');
  const all = {
    box: { id: 'DS-BOX', samples: { default: BOX } },
    tip: { id: 'DS-TIP', samples: { default: TIP } },
    page: { id: 'DS-PAGE', samples: { default: PAGE_SAMPLE } },
    panel: { id: 'DS-PANEL', samples: panelStates, extra: panelExtra },
  };
  for (const [name, el] of Object.entries(all)) {
    put(root, `${DIR(name)}/design/${name}.json`, passport(el.id, DIR(name), Object.keys(el.samples), el.extra));
    put(root, `${DIR(name)}/design/${name}.css`, `.${name} { }\n`);
    for (const [state, text] of Object.entries(el.samples)) put(root, SAMPLE(name, state), text);
  }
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
const OK = (checked, unmarked = 0) => `0 ui-web-embed: OK (${checked} checked, ${unmarked} unmarked)`;
const REFRESHED = (n, u) => `0 ui-web-embed: OK (${n} refreshed, ${u} unchanged)`;
const DRIFT = (line) => `1 EMBED-DRIFT ${PAGE}:${line} DS-PANEL default`;
const IND = (second, s1, s2) => `1 EMBED-STATE-INDISTINCT ${SAMPLE('panel', second)}:1 DS-PANEL ${s1} ${s2}`;
const copies = (r) => r.lines.filter((l) => l.startsWith('CONVERT-COPY')).map((l) => l.split(' ').slice(2).join(' ')).join('|');
const unmatched = (r) => r.lines.filter((l) => l.startsWith('CONVERT-UNMATCHED'));
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const summaryOf = (r) => r.lines.filter((l) => l.startsWith('ui-web-embed: convert')).join('|');

(async () => {
  const SAMPLE_DEFAULT = panelSample(`${lead('Lead')}${AREA}`);

  // ---- UI-WEB-499, UI-WEB-501, UI-WEB-502: an instance fills the slot, `refresh` keeps the fill, `check` reports no drift at it --------------------------
  {
    const fills = ['MINE', 'MINE <b>text</b> and <i>more</i>', ''];
    for (const fill of fills) {
      const written = onPage(panelInst(`${lead('Lead')}${areaOf(fill)}`));
      const root = project({ default: SAMPLE_DEFAULT }, { [PAGE]: written });
      eq(`UI-WEB-499 UI-WEB-333 check reports nothing for an instance that fills the plain slot with ${JSON.stringify(fill)}: a fill that differs from the default content is no drift`, OK(2), sum(await exec(root, 'check')));
      eq(`UI-WEB-502 UI-WEB-155 refresh keeps the fill ${JSON.stringify(fill)} byte for byte and changes nothing`, `${REFRESHED(0, 2)}|${written}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    }

    // The instance with no record has the default content, written with no record (UI-WEB-501, UI-WEB-506).
    const bare = onPage(panelInst(`${lead('Lead')}${DEFAULT_AREA}`));
    const rootBare = project({ default: SAMPLE_DEFAULT }, { [PAGE]: bare });
    eq('UI-WEB-501 UI-WEB-506 an instance that writes no record at the node has the default content and no record, and is no drift', OK(2), sum(await exec(rootBare, 'check')));
    // An instance that wrote the record with the default content in it is no drift either: the fill equals the default.
    const same = onPage(panelInst(`${lead('Lead')}${areaOf('Default')}`));
    const rootSame = project({ default: SAMPLE_DEFAULT }, { [PAGE]: same });
    eq('UI-WEB-333 UI-WEB-502 a fill equal to the default content is no drift and is kept as written', `${OK(2)}|${same}`, `${sum(await exec(rootSame, 'check'))}|${(await exec(rootSame, 'refresh'), read(rootSame, PAGE))}`);

    // A difference outside the fill is drift: refresh writes the rest of the closed fill from the sample and keeps the fill (UI-WEB-502).
    const stale = onPage(panelInst(`${lead('STALE')}${areaOf('MINE')}`));
    const rootStale = project({ default: SAMPLE_DEFAULT }, { [PAGE]: stale });
    eq('UI-WEB-502 UI-WEB-161 a difference in the closed fill outside the plain slot is drift', DRIFT(3), sum(await exec(rootStale, 'check')));
    eq('UI-WEB-502 UI-WEB-399 refresh rewrites the closed fill from the sample around the plain slot and puts the fill of the instance back byte for byte', `${REFRESHED(1, 1)}|${onPage(panelInst(`${lead('Lead')}${areaOf('MINE')}`))}`, `${sum(await exec(rootStale, 'refresh'))}|${read(rootStale, PAGE)}`);
    eq('UI-WEB-502 UI-WEB-155 a second refresh changes nothing', REFRESHED(0, 2), sum(await exec(rootStale, 'refresh')));
    // The record on the instance's own element says nothing about a name: it is no `EMBED-NO-SLOT` for the instance (UI-WEB-501, UI-WEB-181).
    check('UI-WEB-501 UI-WEB-181 the record is the record of the panel: no EMBED-NO-SLOT at the instance that holds the closed fill', !sum(await exec(rootStale, 'check')).includes('EMBED-NO-SLOT'));

    // The instances in a fill are judged on their own (UI-WEB-501): a stale instance in the fill is refreshed, with the fill kept and the rest rewritten.
    for (const [what, leadText] of [['an instance whose closed fill is clean', 'Lead'], ['an instance whose closed fill is stale as well', 'STALE']]) {
      const withTip = onPage(panelInst(`${lead(leadText)}${areaOf(tipInst('Old'))}`));
      const root = project({ default: SAMPLE_DEFAULT }, { [PAGE]: withTip });
      const found = sum(await exec(root, 'check'));
      check(`UI-WEB-501 UI-WEB-190 check judges the instance of the tip in the fill on its own (${what})`, found.includes(`EMBED-DRIFT ${PAGE}:4 DS-TIP default`), found);
      eq(`UI-WEB-501 UI-WEB-502 refresh rewrites the instance of the tip in the fill and keeps the rest of the fill (${what})`, `${REFRESHED(leadText === 'Lead' ? 1 : 2, leadText === 'Lead' ? 2 : 1)}|${onPage(panelInst(`${lead('Lead')}${areaOf(tipInst('Tip'))}`))}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
      eq(`UI-WEB-502 UI-WEB-155 a second refresh changes nothing (${what})`, REFRESHED(0, 3), sum(await exec(root, 'refresh')));
    }

    // A fill that cannot be paired is dropped and the default content written (UI-WEB-502, UI-WEB-436); an element that lost its record fills nothing.
    for (const [what, area] of [
      ['an element of another tag at the node', '<section class="panel__area" data-ds-slot="area">F</section>'],
      ['a record of another name at the node', '<div class="panel__area" data-ds-slot="other">F</div>'],
      ['the element at another position among its siblings', `<span></span>${areaOf('F')}`],
      ['an element that lost its record', '<div class="panel__area">F</div>'],
    ]) {
      const root = project({ default: SAMPLE_DEFAULT }, { [PAGE]: onPage(panelInst(`${lead('Lead')}${area}`)) });
      eq(`UI-WEB-502 UI-WEB-436 ${what} is drift`, DRIFT(3), sum(await exec(root, 'check')));
      eq(`UI-WEB-502 UI-WEB-339 refresh drops the content that pairs with no plain slot (${what}) and writes the default content`, `${REFRESHED(1, 1)}|${onPage(panelInst(`${lead('Lead')}${DEFAULT_AREA}`))}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    }
  }

  // ---- UI-WEB-500: told by its node, never by its name -----------------------------------------------------------------------------------------------
  {
    // Two plain slots of one name at two nodes, and a slot of that name on the own markup of the panel: three marks, none collides with another.
    const sample = `<section data-ds="DS-PANEL@1" class="panel">\n  <div class="panel__own" data-ds-slot="area">Own</div>\n  ${closedBox('<div class="a" data-ds-slot="area">A</div><div class="b" data-ds-slot="area">B</div>')}\n</section>\n`;
    const inst = (own, a, b) => `<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  <div class="panel__own"${own === null ? '' : ' data-ds-slot="area"'}>${own === null ? 'Own' : own}</div>\n  ${closedBox(`<div class="a"${a === null ? '' : ' data-ds-slot="area"'}>${a === null ? 'A' : a}</div><div class="b"${b === null ? '' : ' data-ds-slot="area"'}>${b === null ? 'B' : b}</div>`)}\n</section>`;
    for (const [what, text] of [
      ['all three filled', inst('O!', 'A!', 'B!')],
      ['only the first of the plain slots filled', inst(null, 'A!', null)],
      ['only the second of the plain slots filled', inst(null, null, 'B!')],
      ['only the slot of the own markup filled', inst('O!', null, null)],
    ]) {
      const root = project({ default: sample }, { [PAGE]: onPage(text) });
      eq(`UI-WEB-500 UI-WEB-335 UI-WEB-338 ${what}: check reports nothing, no EMBED-NO-SLOT, no collision of the name`, OK(2), sum(await exec(root, 'check')));
      eq(`UI-WEB-500 UI-WEB-502 refresh keeps every fill at its node (${what})`, `${REFRESHED(0, 2)}|${onPage(text)}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    }
    // The instance fills the slot of the own markup only: the plain slots keep their default content, no fill moves from one node to another.
    const moved = onPage(inst('O!', null, null));
    const rootMoved = project({ default: sample }, { [PAGE]: moved });
    await exec(rootMoved, 'refresh');
    eq('UI-WEB-500 UI-WEB-436 a fill is never moved to another node of the same name', moved, read(rootMoved, PAGE));
  }

  // ---- UI-WEB-499, UI-WEB-508: at any depth, inside a slot of a nested instance that holds an element (closed implicitly) ----------------------------
  {
    const inner = (fill, text = 'P') => closedBox(`<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body"><p class="p">${text}</p><div class="deep" data-ds-slot="area">${fill}</div></div></div>`);
    const sample = `<section data-ds="DS-PANEL@1" class="panel">\n  ${inner('Deep')}\n</section>\n`;
    const instOf = (fill, text) => `<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  ${inner(fill, text)}\n</section>`;
    const written = onPage(instOf('MINE'));
    const root = project({ default: sample }, { [PAGE]: written });
    eq('UI-WEB-499 UI-WEB-437 UI-WEB-435 a plain element with a slot inside a slot that is closed implicitly, deep in the closed fill, is a slot of the panel: check reports nothing', OK(4), sum(await exec(root, 'check')));
    eq('UI-WEB-508 UI-WEB-432 refresh keeps the fill at the deep node byte for byte', `${REFRESHED(0, 4)}|${written}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    const stale = project({ default: sample }, { [PAGE]: onPage(instOf('MINE', 'Q')) });
    eq('UI-WEB-508 UI-WEB-399 a difference outside the deep slot is drift and refresh keeps the fill there', `${DRIFT(3)}|${REFRESHED(1, 3)}|${written}`, `${sum(await exec(stale, 'check'))}|${sum(await exec(stale, 'refresh'))}|${read(stale, PAGE)}`);
    // The neutral form empties the deep slot as well: two states that differ only in it are indistinguishable (UI-WEB-503).
    const other = `<section data-ds="DS-PANEL@1" class="panel">\n  ${inner('Other')}\n</section>\n`;
    eq('UI-WEB-503 UI-WEB-499 two states that differ only by the content of a plain slot inside a slot closed implicitly are EMBED-STATE-INDISTINCT', IND('loading', 'default', 'loading'), sum(await exec(project({ default: sample, loading: other }), 'check')));
  }

  // ---- UI-WEB-503: the neutral form -------------------------------------------------------------------------------------------------------------------
  {
    const a = panelSample(`${lead('Lead')}${AREA}`);
    const bContent = panelSample(`${lead('Lead')}${AREA.replace('Default', 'Other <b>content</b>')}`);
    eq('UI-WEB-503 UI-WEB-390 two states that differ only by the content inside a plain slot are EMBED-STATE-INDISTINCT, whether or not an instance names either', IND('loading', 'default', 'loading'), sum(await exec(project({ default: a, loading: bContent }), 'check')));
    eq('UI-WEB-503 UI-WEB-396 two states that differ only by the content of a plain slot, the element and its record staying as written, give the same finding for refresh', IND('loading', 'default', 'loading'), sum(await exec(project({ default: a, loading: bContent }), 'refresh')));
    for (const [what, other] of [
      ['a text of the closed fill outside the marks', panelSample(`${lead('Other lead')}${AREA}`)],
      ['a node of the closed fill', panelSample(`${lead('Lead')}<hr>${AREA}`)],
      ['a tag of the closed fill', panelSample(`<h3 class="panel__lead">Lead</h3>${AREA}`)],
      ['the tag of the plain element', panelSample(`${lead('Lead')}<section class="panel__area" data-ds-slot="area">Default</section>`)],
      ['the attributes of the plain element', panelSample(`${lead('Lead')}${AREA.replace('class="panel__area"', 'class="panel__area panel__area--wide"')}`)],
      ['the name of the plain slot', panelSample(`${lead('Lead')}${AREA.replace('"area"', '"zone"')}`)],
    ]) {
      eq(`UI-WEB-503 UI-WEB-400 two states that differ by ${what} are distinct`, OK(2), sum(await exec(project({ default: a, loading: other }), 'check')));
    }
  }

  // ---- UI-WEB-504, UI-WEB-505: convert ---------------------------------------------------------------------------------------------------------------
  {
    // Two states of the panel that differ by the lead, so a copy is told to be one of them by the lead and no slot mark is inferred.
    const states = { default: panelSample(`${lead('Lead')}${AREA}`), loading: panelSample(`${lead('Alt')}${AREA}`) };
    const filled = `<section data-ds="DS-PANEL@1" class="panel" data-ds-state="loading">\n  ${closedBox(`${lead('Alt')}${areaOf('Other <i>x</i>')}`)}\n</section>`;
    const root = project(states, { [PAGE]: onPage(copyPanel(`${lead('Alt')}<div class="panel__area">Other <i>x</i></div>`)) });
    const before = Object.fromEntries(['default', 'loading'].map((s) => [s, read(root, SAMPLE('panel', s))]));
    const out = await exec(root, 'convert');
    check('UI-WEB-504 UI-WEB-194 UI-WEB-418 a copy that differs from the sample only in the content of the plain slot matches the state of its lead', unmatched(out).length === 0 && /DS-PANEL loading/.test(copies(out)), JSON.stringify(out.lines));
    eq('UI-WEB-505 UI-WEB-176 UI-WEB-202 convert writes the content as the fill: the record on the element of the copy at the node, in the place where the expansion writes it, no other byte changes', `${onPage(filled)}|${SUMMARY(0, 2, 0, 0)}`, `${read(root, PAGE)}|${summaryOf(out)}`);
    eq('UI-WEB-505 UI-WEB-488 convert writes no plain slot into a sample, and no mark', JSON.stringify(before), JSON.stringify(Object.fromEntries(['default', 'loading'].map((s) => [s, read(root, SAMPLE('panel', s))]))));
    eq('UI-WEB-505 UI-WEB-445 the instance passes check and check --release, refresh writes nothing, and a second convert changes nothing', `${OK(3)}|${OK(3)}|${REFRESHED(0, 3)}|0 ${SUMMARY(0, 0, 0, 0)}`, `${sum(await exec(root, 'check'))}|${sum(await exec(root, 'check', '--release'))}|${sum(await exec(root, 'refresh'))}|${sum(await exec(root, 'convert'))}`);

    // The record stands where the expansion writes it, in the attribute order of the sample, not at the end of the start tag (UI-WEB-505, UI-WEB-481).
    const first = (inner) => inner.replace('class="panel__area" data-ds-slot="area"', 'data-ds-slot="area" class="panel__area"');
    const ordered = project({ default: panelSample(`${lead('Lead')}${first(AREA)}`), loading: panelSample(`${lead('Alt')}${first(AREA)}`) }, { [PAGE]: onPage(copyPanel(`${lead('Alt')}<div class="panel__area">Other</div>`)) });
    await exec(ordered, 'convert');
    eq('UI-WEB-505 UI-WEB-481 a sample that writes data-ds-slot before another attribute gets the record before it in the instance, as the expansion writes it, and the instance passes check', `${onPage(panelInst(`${lead('Alt')}<div data-ds-slot="area" class="panel__area">Other</div>`, 'loading'))}|${OK(3)}`, `${read(ordered, PAGE)}|${sum(await exec(ordered, 'check', '--release'))}`);

    // A content equal to the default content is recorded as nothing (UI-WEB-505).
    const same = project(states, { [PAGE]: onPage(copyPanel(`${lead('Alt')}${DEFAULT_AREA}`)) });
    await exec(same, 'convert');
    eq('UI-WEB-505 UI-WEB-204 a content equal to the default content of the sample is recorded as nothing', onPage(panelInst(`${lead('Alt')}${DEFAULT_AREA}`, 'loading')), read(same, PAGE));

    // An empty content is a content too (UI-WEB-499: the content may be empty, and a copy's empty element is its own fill).
    const empty = project(states, { [PAGE]: onPage(copyPanel(`${lead('Alt')}<div class="panel__area"></div>`)) });
    await exec(empty, 'convert');
    eq('UI-WEB-505 UI-WEB-504 an empty content is a fill the copy owns, recorded on its element', onPage(panelInst(`${lead('Alt')}${areaOf('')}`, 'loading')), read(empty, PAGE));

    // The nested copies in the content are converted first (UI-WEB-504, UI-WEB-197) and stay in the fill.
    const nested = project(states, { [PAGE]: onPage(copyPanel(`${lead('Alt')}<div class="panel__area"><a data-ds="DS-TIP@1" class="tip">Tip</a></div>`)) });
    const nout = await exec(nested, 'convert');
    eq('UI-WEB-504 UI-WEB-197 the copy of the tip in the content is converted first and stands in the fill of the instance', onPage(panelInst(`${lead('Alt')}${areaOf(tipInst('Tip'))}`, 'loading')), read(nested, PAGE));
    eq('UI-WEB-504 UI-WEB-505 the nested copy and the panel are converted, and the tree is clean', `0 ${SUMMARY(0, 3, 0, 0)}|${OK(4)}`, `${nout.code} ${summaryOf(nout)}|${sum(await exec(nested, 'check', '--release'))}`);

    // Any other difference inside the closed fill keeps the copy from matching as it stands (UI-WEB-504, UI-WEB-444, UI-WEB-508).
    for (const [what, inner] of [
      ['a text of the closed fill outside the plain slot', `${lead('Alt')}<hr><div class="panel__area">X</div>`],
      ['the tag of the plain element', `${lead('Alt')}<section class="panel__area">X</section>`],
      ['an attribute of the plain element', `${lead('Alt')}<div class="panel__area panel__area--wide">X</div>`],
    ]) {
      const bad = project(states, { [PAGE]: onPage(copyPanel(inner)) });
      const o = await exec(bad, 'convert');
      check(`UI-WEB-504 UI-WEB-444 UI-WEB-508 a copy that differs by ${what} does not match a state as it stands: the slot of the content does not hide it`, !/data-ds-state="loading"/.test(read(bad, PAGE)) && !copies(o).includes('DS-PANEL loading'), JSON.stringify(o.lines));
    }
  }

  // ---- UI-WEB-506: a combination of states, and a sample or an instance with no plain slot -------------------------------------------------------------
  {
    const withClass = (inner, cls) => panelSample(inner, cls);
    const comb = { default: withClass(`${lead('Lead')}${AREA}`), wide: withClass(`${lead('Lead')}${AREA}`, 'panel panel-wide'), tinted: withClass(`${lead('Lead')}${AREA}`, 'panel panel-tinted') };
    const text = panelInst(`${lead('Lead')}${areaOf('MINE')}`, 'default wide tinted', 'panel panel-wide panel-tinted');
    const root = project(comb, { [PAGE]: onPage(text) }, { base: 'default' });
    eq('UI-WEB-506 UI-WEB-225 a plain slot of the composed result of an instance of several states is a slot of the element: check and refresh keep the fill', `${OK(4)}|${REFRESHED(0, 4)}|${onPage(text)}`, `${sum(await exec(root, 'check'))}|${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    const copy = `<section data-ds="DS-PANEL@1" class="panel panel-wide panel-tinted">\n  <div data-ds="DS-BOX@1" class="box"><div class="box__body">${lead('Lead')}<div class="panel__area">Other</div></div></div>\n</section>`;
    const conv = project(comb, { [PAGE]: onPage(copy) }, { base: 'default' });
    const o = await exec(conv, 'convert');
    eq('UI-WEB-506 UI-WEB-505 a copy of a combination converts with the content written as the fill of the instance, and the result passes check', `${onPage(panelInst(`${lead('Lead')}${areaOf('Other')}`, 'wide tinted', 'panel panel-wide panel-tinted'))}|${OK(4)}`, `${read(conv, PAGE)}|${sum(await exec(conv, 'check', '--release'))}`);
    check('UI-WEB-506 UI-WEB-505 the copy is reported as converted to the combination and nothing is unmatched', unmatched(o).length === 0 && /DS-PANEL wide,tinted/.test(copies(o)), JSON.stringify(o.lines));

    // A sample with no plain slot is read as before: an instance whose closed fill holds a record on a plain element keeps the markup of the sample, and the
    // fill the instance wrote there is dropped as before.
    const noSlot = panelSample(`${lead('Lead')}${DEFAULT_AREA}`);
    const dropped = project({ default: noSlot }, { [PAGE]: onPage(panelInst(`${lead('Lead')}${areaOf('MINE')}`)) });
    eq('UI-WEB-506 UI-WEB-430 a sample that holds no slot on a plain element is read as before: the same drift, and the instance gets the sample', `${DRIFT(3)}|${REFRESHED(1, 1)}|${onPage(panelInst(`${lead('Lead')}${DEFAULT_AREA}`))}`, `${sum(await exec(dropped, 'check'))}|${sum(await exec(dropped, 'refresh'))}|${read(dropped, PAGE)}`);
  }

  // ---- UI-WEB-507: no new finding ---------------------------------------------------------------------------------------------------------------------
  {
    // A value that is no name, or an element with no end tag, is no slot of the panel and gives no finding: an instance that writes the sample as it stands is clean.
    const odd = panelSample(`<div class="x" data-ds-slot="Bad_Name">N</div><br data-ds-slot="v"><div class="y" data-ds-slot="">E</div>`);
    const oddInst = onPage(panelInst('<div class="x" data-ds-slot="Bad_Name">N</div><br data-ds-slot="v"><div class="y" data-ds-slot="">E</div>'));
    const rootOdd = project({ default: odd }, { [PAGE]: oddInst });
    eq('UI-WEB-507 UI-WEB-174 UI-WEB-496 a value that is no slot name and an element with no end tag are no slot of the element: no finding, the markup stays as written', `${OK(2)}|${REFRESHED(0, 2)}|${oddInst}`, `${sum(await exec(rootOdd, 'check'))}|${sum(await exec(rootOdd, 'refresh'))}|${read(rootOdd, PAGE)}`);
    // Inside the content of an open slot a plain element with the attribute is no slot of the element either.
    const open = `<section data-ds="DS-PANEL@1" class="panel">\n  <div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body"><div class="x" data-ds-slot="area">D</div></div></div>\n</section>\n`;
    const openInst = onPage(open.replace('class="panel">', 'class="panel" data-ds-state="default">').trim());
    const rootOpen = project({ default: open }, { [PAGE]: openInst });
    eq('UI-WEB-507 UI-WEB-499 a plain element with the attribute inside the fill of an open slot is no mark and gives no finding', `${OK(2)}|${REFRESHED(0, 2)}`, `${sum(await exec(rootOpen, 'check'))}|${sum(await exec(rootOpen, 'refresh'))}`);
    // `data-ds-closed-slot` on a plain element is refused as before, and the element is no slot.
    const closedOnPlain = panelSample('<div class="x" data-ds-slot="area" data-ds-closed-slot="area">N</div>');
    const rootClosed = project({ default: closedOnPlain });
    eq('UI-WEB-507 UI-WEB-427 UI-WEB-401 data-ds-closed-slot on a plain element is EMBED-CLOSED-SLOT with the reason outside a passed-through place', `1 EMBED-CLOSED-SLOT ${SAMPLE('panel')}:2 area outside a passed-through place`, sum(await exec(rootClosed, 'check')));
    // A fill that no plain slot takes is dropped by refresh, as for any value inside a closed fill (UI-WEB-436, UI-WEB-502).
    const rootNone = project({ default: noSlotSample() }, { [PAGE]: onPage(panelInst(`${lead('Lead')}${areaOf('F')}`)) });
    check('UI-WEB-507 UI-WEB-436 UI-WEB-502 a fill at a node where the sample has no plain slot gives no finding but the drift, and refresh drops it', sum(await exec(rootNone, 'check')) === DRIFT(3) && !sum(await exec(rootNone, 'refresh')).includes('EMBED-'));
  }

  // ---- UI-DSG-115 to UI-DSG-118: the text the layer gives the Designer ---------------------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const start = style.indexOf('**A slot on a plain element inside a closed fill.**');
    const section = style.slice(start, style.indexOf('\n', start));
    check('UI-DSG-115 the text exists in the embedded section', start > style.indexOf('<!-- id: embedded -->'));
    check('UI-DSG-115 UI-WEB-499 the text says when to write the slot on a plain element of a closed fill: the element renders the fill itself and an instance is meant to put its own content at one spot', /When the element renders a closed fill itself but an instance is meant to put its own content at one spot in it, write `data-ds-slot="<name>"` on that element inside the fill, with a slot name and the default content between its tags/.test(section));
    check('UI-DSG-115 UI-DSG-91 it says that the element has an end tag, carries no data-ds of its own, may stand at any depth, and is a slot of the element although the rest of the fill stays its own markup', /the element has an end tag, carries no `data-ds` of its own, may stand at any depth in the closed fill, and is a slot of the element although the rest of the fill stays its own markup/.test(section));
    check('UI-DSG-115 UI-WEB-505 it says that no command writes this mark', /No command writes this mark, so you write it by hand/.test(section));
    check('UI-DSG-116 UI-WEB-501 the text says how an instance fills it: the record on the element at the same node, the content inside as the fill, the default content with none', /An instance fills it by writing `data-ds-slot="<name>"` on the element at the same node of the closed fill, with the content inside it as the fill; an instance that writes none has the default content/.test(section));
    check('UI-DSG-116 UI-WEB-500 it says that the slot is told by its node and not by its name, so one name may stand at several nodes', /told by its node and never by its name, so one name may stand at several nodes/.test(section));
    check('UI-DSG-116 UI-WEB-502 UI-DSG-61 it says that refresh keeps the fill and writes the rest of the closed fill, and check reports drift only outside the fills', /`refresh` keeps the fill and writes the rest of the closed fill from the sample, and `check` reports drift only outside the fills/.test(section));
    check('UI-DSG-116 UI-DSG-92 UI-DSG-60 it says that a fill at a node, tag or name that matches no slot is dropped and the default content written, so the instances are reread and refreshed after a change of structure', /a fill at a node, tag or name that matches no such slot is dropped and the default content is written, so reread the instances after changing the structure of a closed fill and run `refresh`/.test(section));
    check('UI-DSG-117 UI-WEB-503 UI-DSG-81 the text says that two states that differ only by the content inside such a slot are EMBED-STATE-INDISTINCT, cleared by a change at a place no instance owns', /Two states that differ only by the content inside such a slot are `EMBED-STATE-INDISTINCT`, cleared by a change at a place no instance owns/.test(section));
    check('UI-DSG-117 UI-DSG-93 it says that two states that differ by a node, a tag or a text of the closed fill outside the marks are distinct', /two states that differ by a node, a tag or a text of the closed fill outside the marks are distinct/.test(section));
    check('UI-DSG-117 UI-WEB-504 UI-WEB-505 it says that convert treats the content as a place where a copy may differ, converts the nested copies first, writes the content as the fill, a content equal to the default recorded as nothing, and that any other difference keeps the copy unmatched', /`convert` treats the content of such a slot as a place where a copy may differ, converts the nested copies in it first, and writes the content as the fill of the instance, a content equal to the default recorded as nothing; any other difference inside the closed fill keeps the copy unmatched as it stands/.test(section));
    check('UI-DSG-118 UI-WEB-507 the text says that the slot adds no finding: a value that is no slot name, an element with no end tag, or the content of an open slot is no slot and stays markup, cleared by a valid name on an element with an end tag at an allowed place', /A slot on a plain element adds no finding: a `data-ds-slot` whose value is no slot name, or on an element with no end tag, or inside the content of an open slot, is no slot of the element and stays its markup, so clear it by writing a valid name on an element with an end tag at a place the closed fill allows/.test(section));
    check('UI-DSG-118 UI-WEB-427 UI-DSG-84 it says that data-ds-closed-slot on a plain element is EMBED-CLOSED-SLOT with the reason outside a passed-through place, cleared by removing the attribute', /`data-ds-closed-slot` on a plain element is refused as `EMBED-CLOSED-SLOT` with the reason `outside a passed-through place`; clear it by removing the attribute/.test(section));
    check('UI-DSG-118 UI-DSG-92 it says that a fill an instance writes at a node that has no such slot is dropped by refresh', /clear it by removing the attribute, and a fill an instance writes at a node that has no such slot is dropped by `refresh`/.test(section));
  }

  finish('ui-web-embed plain slot in a closed fill (an instance fills it by node, refresh keeps the fill, check reports drift only outside it, the neutral form empties it, convert writes the content as the fill, no new finding, the text the Designer reads)');
})();

// A sample of the panel that holds no slot on a plain element at the node.
function noSlotSample() {
  return panelSample(`${lead('Lead')}${DEFAULT_AREA}`);
}
