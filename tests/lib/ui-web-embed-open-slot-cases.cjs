// tests/lib/ui-web-embed-open-slot-cases.cjs -- the cases of tests/ui-web-embed-open-slot.test.sh for the slot of a nested instance that the sample of an element
// opens to its instances (Task #1367; facts UI-WEB-537 to UI-WEB-548, UI-DSG-128 to UI-DSG-131, and the facts they edit, named in the label of each case:
// UI-WEB-193, UI-WEB-419, UI-WEB-433, UI-WEB-435, UI-WEB-437, UI-DSG-93): the attribute `data-ds-open-slot="<name>"` on the slot element of a nested instance
// inside a closed fill makes that slot a mark of the element although its content holds elements, so an instance fills it with any number of child
// elements, `refresh` keeps them, `check` finds no drift there, `convert` lets a copy hold any content there and writes it into the instance, the neutral form
// empties it, and the marks inside the content are the instance's own; a refused attribute is `EMBED-OPEN-SLOT <file>:<line> <name> <reason>`; in an instance of
// several states it composes as any attribute. The fixture is a project of neutral elements (a panel that closes the slot of the box it embeds and writes a
// pips element with an opened slot inside that fill, a box, a pips, a tip, a page), a screen and a layout; no Storybook, no browser. The command runs in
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
const SCREEN_DIR = 'src/features/main/screens/home';
const SCREEN = `${SCREEN_DIR}/design/samples/default.html`;
const LAYOUT_DIR = 'src/app/layouts/main';
const LAYOUT = `${LAYOUT_DIR}/design/samples/default.html`;

const BOX = '<div data-ds="DS-BOX@1" class="box"><div class="box__body" data-ds-slot="body">Empty</div></div>\n';
// The pips: its root is itself the slot `items`, so a panel that embeds it passes the record of the root through.
const PIPS = '<div data-ds="DS-PIPS@1" class="pips" data-ds-slot="items">Empty</div>\n';
const TIP = '<a data-ds="DS-TIP@1" class="tip" data-ds-text="label">Tip</a>\n';
const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';
const pip = (n) => `<span class="pip">${n}</span>`;
const pipsOf = (n) => Array.from({ length: n }, (_, i) => pip(i + 1)).join('');
const OPEN = (name = 'items') => ` data-ds-open-slot="${name}"`;
const CLOSED = (name = 'body') => ` data-ds-closed-slot="${name}"`;
// The pips as an instance, with `attr` written after the record (what the panel writes at the slot); `content` is the slot content.
const pipsInst = (content, attr = OPEN()) => `<div data-ds="DS-PIPS@1" class="pips" data-ds-state="default" data-ds-slot="items"${attr}>${content}</div>`;
// The box with its slot closed by the panel, around `inner`.
const closedBox = (inner) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">${inner}</div></div>`;
const tipInst = (label) => `<a data-ds="DS-TIP@1" class="tip" data-ds-state="default" data-ds-text="label">${label}</a>`;
// The sample of the panel, and an instance of it as it stands on a page (the root record added, as the expansion writes it).
const panelSample = (inner, root = 'panel') => `<section data-ds="DS-PANEL@1" class="${root}">\n  ${closedBox(inner)}\n</section>\n`;
const panelInst = (inner, state = 'default', root = 'panel') => `<section data-ds="DS-PANEL@1" class="${root}" data-ds-state="${state}">\n  ${closedBox(inner)}\n</section>`;
const onPage = (inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  ${inner}\n</main>\n`;
// The copy the same markup comes from: no `data-ds-state`, no record.
const copyPanel = (content, root = 'panel') => `<section data-ds="DS-PANEL@1" class="${root}">\n  <div data-ds="DS-BOX@1" class="box"><div class="box__body"><div data-ds="DS-PIPS@1" class="pips">${content}</div></div></div>\n</section>`;

function passport(id, dir, states) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}

// `states` maps a state of the panel to its sample text; `files` replaces or adds files by repo-relative path.
function project(states, files = {}) {
  const root = tmp('ui-web-embed-open-slot');
  const all = { box: BOX, pips: PIPS, tip: TIP, page: PAGE_SAMPLE };
  for (const [dir, id, names] of [['panel', 'DS-PANEL', Object.keys(states)], ['box', 'DS-BOX', ['default']], ['pips', 'DS-PIPS', ['default']], ['tip', 'DS-TIP', ['default']], ['page', 'DS-PAGE', ['default']]]) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), names));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    if (all[dir] !== undefined) put(root, SAMPLE(dir), all[dir]);
  }
  for (const [name, text] of Object.entries(states)) put(root, SAMPLE('panel', name), text);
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
const OK = (checked, unmarked = 0) => `0 ui-web-embed: OK (${checked} checked, ${unmarked} unmarked)`;
const REFRESHED = (n, u) => `0 ui-web-embed: OK (${n} refreshed, ${u} unchanged)`;
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const DRIFT = (line, id = 'DS-PANEL') => `1 EMBED-DRIFT ${PAGE}:${line} ${id} default`;
const IND = (second, s1, s2) => `EMBED-STATE-INDISTINCT ${SAMPLE('panel', second)}:1 DS-PANEL ${s1} ${s2}`;
const OPN = (rel, line, name, reason) => `EMBED-OPEN-SLOT ${rel}:${line} ${name} ${reason}`;
const OUTSIDE = 'outside a closed fill';
const BOTH = 'closed and opened on one node';
const NO_RECORD = 'no slot record of that name on the node';
const copies = (r) => r.lines.filter((l) => l.startsWith('CONVERT-COPY')).map((l) => l.split(' ').slice(2).join(' ')).join('|');
const unmatched = (r) => r.lines.filter((l) => l.startsWith('CONVERT-UNMATCHED'));
const summaryOf = (r) => r.lines.filter((l) => l.startsWith('ui-web-embed: convert')).join('|');

(async () => {
  const SAMPLE_DEFAULT = panelSample(pipsInst(pipsOf(4)));

  // ---- UI-WEB-537, UI-WEB-538, UI-WEB-539: an instance fills the opened slot with any content, refresh keeps it, check reports no drift -------------
  {
    const sampleRoot = project({ default: SAMPLE_DEFAULT });
    eq('UI-WEB-537 UI-WEB-539 the sample that holds the attribute is clean: check and refresh find the pips instance in it unchanged, with the attribute after the record', `${OK(2)}|${REFRESHED(0, 2)}`, `${sum(await exec(sampleRoot, 'check'))}|${sum(await exec(sampleRoot, 'refresh'))}`);
    eq('UI-WEB-539 the sample is the same after refresh', SAMPLE_DEFAULT, read(sampleRoot, SAMPLE('panel')));

    // 0, 3 and 7 child elements, text only and nothing at all: every content is the instance's own.
    for (const content of ['', pipsOf(3), pipsOf(7), pipsOf(10), 'text only', `${pip(1)} and text`]) {
      const written = onPage(panelInst(pipsInst(content)));
      const root = project({ default: SAMPLE_DEFAULT }, { [PAGE]: written });
      eq(`UI-WEB-539 UI-WEB-538 check reports nothing for an instance that fills the opened slot with ${JSON.stringify(content)}: a content that differs from the default is no drift`, OK(4), sum(await exec(root, 'check')));
      eq(`UI-WEB-539 UI-WEB-155 refresh keeps the content ${JSON.stringify(content)} byte for byte and changes nothing`, `${REFRESHED(0, 4)}|${written}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
      eq('UI-WEB-539 UI-WEB-155 a second refresh changes nothing', `${REFRESHED(0, 4)}|${written}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    }

    // An instance that wrote no content record has the default content of the sample and is no drift either; the record and the attribute stay on the node.
    const bare = onPage(panelInst(pipsInst(pipsOf(4))));
    check('UI-WEB-538 UI-WEB-333 an instance that holds the default content of the opened slot is no drift', (await exec(project({ default: SAMPLE_DEFAULT }, { [PAGE]: bare }), 'check')).code === 0);

    // A difference outside the opened slot is drift: refresh writes the rest of the closed fill from the sample and keeps the content of the instance.
    // The node that is stale stands after the opened slot, so the slot keeps its node identity (a node before it would move the slot, UI-WEB-436).
    const TAIL = '<i class="tail">end</i>';
    const sampleTail = panelSample(`${pipsInst(pipsOf(4))}${TAIL}`);
    const stale = onPage(panelInst(`${pipsInst(pipsOf(3))}<i class="tail">STALE</i>`));
    const rootStale = project({ default: sampleTail }, { [PAGE]: stale });
    eq('UI-WEB-539 UI-WEB-161 a difference in the closed fill outside the opened slot is drift', DRIFT(3), sum(await exec(rootStale, 'check')));
    eq('UI-WEB-539 UI-WEB-399 refresh writes the closed fill from the sample around the opened slot and puts the 3 child elements back byte for byte', `${REFRESHED(1, 3)}|${onPage(panelInst(`${pipsInst(pipsOf(3))}${TAIL}`))}`, `${sum(await exec(rootStale, 'refresh'))}|${read(rootStale, PAGE)}`);
    eq('UI-WEB-539 UI-WEB-155 and a second refresh changes nothing', REFRESHED(0, 4), sum(await exec(rootStale, 'refresh')));
    check('UI-WEB-538 UI-WEB-181 the instance never gets EMBED-NO-SLOT for the opened slot', !(await exec(rootStale, 'check')).lines.some((l) => l.includes('EMBED-NO-SLOT')));

    // An instance written before the attribute existed (the record and no attribute) is drift and refresh writes the attribute after the record, keeping the content.
    const old = onPage(panelInst(pipsInst(pipsOf(3), '')));
    const rootOld = project({ default: SAMPLE_DEFAULT }, { [PAGE]: old });
    eq('UI-WEB-539 UI-WEB-161 an instance with the record and no attribute is drift', DRIFT(3), sum(await exec(rootOld, 'check')));
    eq('UI-WEB-539 UI-WEB-333 refresh writes the attribute after the record and keeps the content', `${REFRESHED(1, 3)}|${onPage(panelInst(pipsInst(pipsOf(3))))}`, `${sum(await exec(rootOld, 'refresh'))}|${read(rootOld, PAGE)}`);

    // The marks of a nested instance inside the content are the instance's own and no marks of the panel (UI-WEB-538): the tip instance there is judged on its own.
    const staleTip = '<a data-ds="DS-TIP@1" class="tip" data-ds-state="default">Old</a>';
    const withTip = onPage(panelInst(pipsInst(`${pip(1)}${staleTip}`)));
    const rootTip = project({ default: SAMPLE_DEFAULT }, { [PAGE]: withTip });
    const tipFound = sum(await exec(rootTip, 'check'));
    check('UI-WEB-538 UI-WEB-190 UI-WEB-161 an instance of the tip inside the content is judged on its own (drift: it lacks the record of its label)', tipFound.includes(`EMBED-DRIFT ${PAGE}:4 DS-TIP default`) && !tipFound.includes('DS-PANEL'), tipFound);
    eq('UI-WEB-538 refresh rewrites the tip and keeps the rest of the content', `${REFRESHED(1, 4)}|${onPage(panelInst(pipsInst(`${pip(1)}<a data-ds="DS-TIP@1" class="tip" data-ds-state="default">Tip</a>`)))}`, `${sum(await exec(rootTip, 'refresh'))}|${read(rootTip, PAGE)}`);

    // Without the attribute the same content is the own markup of the panel (UI-WEB-437): a content with another count is drift, and the sample's content comes back.
    const without = project({ default: panelSample(pipsInst(pipsOf(4), '')) }, { [PAGE]: onPage(panelInst(pipsInst(pipsOf(3), ''))) });
    eq('UI-WEB-548 UI-WEB-437 without the attribute every rule is as before: an instance with 3 child elements where the sample holds 4 is drift', DRIFT(3), sum(await exec(without, 'check')));
    eq('UI-WEB-548 UI-WEB-437 and refresh writes the 4 child elements of the sample', `${REFRESHED(1, 3)}|${onPage(panelInst(pipsInst(pipsOf(4), '')))}`, `${sum(await exec(without, 'refresh'))}|${read(without, PAGE)}`);
  }

  // ---- UI-WEB-540, UI-WEB-548: convert ------------------------------------------------------------------------------------------------------------
  {
    for (const n of [0, 1, 3, 4, 7, 10]) {
      const root = project({ default: SAMPLE_DEFAULT }, { [PAGE]: onPage(copyPanel(pipsOf(n))) });
      const r = await exec(root, 'convert');
      eq(`UI-WEB-540 a copy of the panel with ${n} child elements in the pips converts (CONVERT-COPY for the panel, the box and the pips)`, `0|DS-PANEL default|DS-BOX default|DS-PIPS default|${SUMMARY(0, 3, 0, 0)}`, `${r.code}|${r.lines.filter((l) => l.startsWith('CONVERT-COPY')).map((l) => l.split(' ').slice(2).join(' ')).join('|')}|${summaryOf(r)}`);
      const written = read(root, PAGE);
      check(`UI-WEB-540 UI-WEB-539 the instance written for the copy with ${n} child elements carries them byte for byte, the record and the attribute on the node`, written.includes(pipsInst(pipsOf(n))), written);
      eq(`UI-WEB-540 a second convert of the ${n} child elements changes nothing`, `0 ${SUMMARY(0, 0, 0, 0)}|${written}`, `${sum(await exec(root, 'convert'))}|${read(root, PAGE)}`);
      eq(`UI-WEB-540 UI-WEB-161 check is clean on the converted ${n} child elements, and so is a refresh`, `${OK(4)}|${REFRESHED(0, 4)}`, `${sum(await exec(root, 'check'))}|${sum(await exec(root, 'refresh'))}`);
    }

    // The same fixture without the attribute behaves as before: the copy with 3 child elements where the sample holds 4 is no match. A mark on the panel keeps
    // `convert` from inferring a slot at its root, so the difference stays unmatched (the sample holds `data-ds-text`).
    const labelled = (inner) => `<section data-ds="DS-PANEL@1" class="panel"><h2 data-ds-text="title">T</h2>\n  ${closedBox(inner)}\n</section>\n`;
    const sampleNo = labelled(pipsInst(pipsOf(4), ''));
    const copyNo = (n) => onPage(`<section data-ds="DS-PANEL@1" class="panel"><h2>T</h2>\n  <div data-ds="DS-BOX@1" class="box"><div class="box__body"><div data-ds="DS-PIPS@1" class="pips">${pipsOf(n)}</div></div></div>\n</section>`);
    const noAttr = project({ default: sampleNo }, { [PAGE]: copyNo(3) });
    const nr = await exec(noAttr, 'convert');
    const MARK = `CONVERT-MARK ${SAMPLE('panel')}:1 DS-PANEL default slot slot-1`;
    check('UI-WEB-548 UI-WEB-437 without the attribute the copy with 3 child elements is no match as it stands: the closed fill is the own markup, so convert needs a slot mark inferred at the root of the sample, as on v2.61.0', nr.lines.includes(MARK), JSON.stringify(nr.lines));
    check('UI-WEB-548 and with 4 child elements it converts as before, with no mark inferred', copies(await exec(project({ default: sampleNo }, { [PAGE]: copyNo(4) }), 'convert')).startsWith('DS-PANEL default') && !(await exec(project({ default: sampleNo }, { [PAGE]: copyNo(4) }), 'convert')).lines.includes(MARK));
    const withAttr = project({ default: labelled(pipsInst(pipsOf(4))) }, { [PAGE]: copyNo(3) });
    const wr = await exec(withAttr, 'convert');
    check('UI-WEB-540 and with the attribute in the sample the same copy converts and no mark is inferred', copies(wr).startsWith('DS-PANEL default') && !wr.lines.some((l) => l.startsWith('CONVERT-MARK')), JSON.stringify(wr.lines));

    // The attribute stays on its element byte for byte in every sample convert rewrites, and convert writes it into no sample (UI-WEB-548).
    const before = read(withAttr, SAMPLE('panel'));
    check('UI-WEB-548 convert leaves the attribute of the sample as written and writes none', before.includes(`data-ds-slot="items"${OPEN()}`) && (before.match(/data-ds-open-slot/g) || []).length === 1, before);
    // A copy that holds the attribute at the slot element of a nested copy as the expansion writes it is no difference: it matches with it and without it, and the
    // instance written for it carries the attribute once (UI-WEB-548, UI-WEB-194, UI-WEB-442).
    const innerBox = (attr) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body"${attr}>${pipsOf(5)}</div></div>`;
    const sampleBox = panelSample(innerBox(OPEN('body')));
    const copyBoxOf = (inner) => onPage(`<section data-ds="DS-PANEL@1" class="panel">\n  <div data-ds="DS-BOX@1" class="box"><div class="box__body">${inner}</div></div>\n</section>`);
    const bareInner = `<div data-ds="DS-BOX@1" class="box"><div class="box__body">${pipsOf(5)}</div></div>`;
    const results = [];
    for (const [what, inner] of [['an instance of the box without the attribute', innerBox('')], ['an instance of the box that holds the attribute', innerBox(OPEN('body'))], ['a copy of the box, converted first, without the attribute', bareInner]]) {
      const rh = project({ default: sampleBox }, { [PAGE]: copyBoxOf(inner) });
      const hr = await exec(rh, 'convert');
      results.push(read(rh, PAGE));
      check(`UI-WEB-548 UI-WEB-194 UI-WEB-442 a copy of the panel with ${what} at the opened slot matches, no mark is inferred and nothing is unmatched`, hr.lines.some((l) => l.startsWith('CONVERT-COPY ') && l.endsWith(' DS-PANEL default')) && unmatched(hr).length === 0 && !hr.lines.some((l) => l.startsWith('CONVERT-MARK')), JSON.stringify(hr.lines));
      check(`UI-WEB-548 the instance written for ${what} carries the attribute once, after the record, and the 5 child elements`, (read(rh, PAGE).match(/data-ds-open-slot/g) || []).length === 1 && read(rh, PAGE).includes(`data-ds-slot="body"${OPEN('body')}>${pipsOf(5)}</div>`), read(rh, PAGE));
      eq(`UI-WEB-548 UI-WEB-161 check is clean and a second convert changes nothing (${what})`, `${OK(4)}|0 ${SUMMARY(0, 0, 0, 0)}`, `${sum(await exec(rh, 'check'))}|${sum(await exec(rh, 'convert'))}`);
    }
    check('UI-WEB-548 UI-WEB-447 the copy that holds the attribute and the records converts to the same instance as one that holds none', results[0] === results[1] && results[1] === results[2], results.join('\n=====\n'));

    // An element tagged with data-ds that carries the attribute and no data-ds-state is CONVERT-UNMATCHED with the reason `marks without a state` (UI-WEB-419).
    const page = `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <div data-ds="DS-PIPS@1" class="pips"${OPEN()}><i>x</i></div>\n</main>\n`;
    const root = project({ default: panelSample('<b>row</b>') }, { [PAGE]: page });
    eq('UI-WEB-548 UI-WEB-419 UI-WEB-193 an element with data-ds and data-ds-open-slot and no data-ds-state is CONVERT-UNMATCHED with the reason marks without a state, and is left as it is', `1 CONVERT-UNMATCHED ${PAGE}:3 DS-PIPS marks without a state|${SUMMARY(0, 0, 1, 0)}|${page}`, `${sum(await exec(root, 'convert'))}|${read(root, PAGE)}`);

    // A nested copy inside the content is judged as in any filled open slot (UI-WEB-197, UI-WEB-212): a copy of the tip in the content converts.
    const tipCopy = onPage(copyPanel(`${pip(1)}<a data-ds="DS-TIP@1" class="tip">Tip</a>`));
    const rt = project({ default: SAMPLE_DEFAULT }, { [PAGE]: tipCopy });
    const tr = await exec(rt, 'convert');
    eq('UI-WEB-540 UI-WEB-197 UI-WEB-212 the copies in the content are judged on their own: the tip copy converts with the panel', `0|DS-PANEL default|DS-BOX default|DS-PIPS default|DS-TIP default|${SUMMARY(0, 4, 0, 0)}`, `${tr.code}|${copies(tr)}|${summaryOf(tr)}`);
    eq('UI-WEB-540 and the converted tree is clean', OK(5), sum(await exec(rt, 'check')));
  }

  // ---- UI-WEB-541: the neutral form empties the opened slot ------------------------------------------------------------------------------------------
  {
    const two = (a, b) => ({ default: panelSample(pipsInst(a)), alt: panelSample(pipsInst(b)) });
    const rootCount = project(two(pipsOf(4), pipsOf(2)));
    eq('UI-WEB-541 UI-WEB-390 two states that differ only in the number of child elements inside the opened slot are EMBED-STATE-INDISTINCT', `1 ${IND('alt', 'default', 'alt')}`, sum(await exec(rootCount, 'check')));
    check('UI-WEB-541 UI-WEB-393 refresh prints the same line and fails', (await exec(rootCount, 'refresh')).lines.includes(IND('alt', 'default', 'alt')));
    eq('UI-WEB-541 two states that differ only in a text inside it are indistinct as well', `1 ${IND('alt', 'default', 'alt')}`, sum(await exec(project(two(pipsOf(4), 'text')), 'check')));
    eq('UI-WEB-541 and so are an empty content and one with elements', `1 ${IND('alt', 'default', 'alt')}`, sum(await exec(project(two(pipsOf(4), '')), 'check')));
    // Two states that differ elsewhere in the closed fill are distinct (UI-WEB-433), whatever the opened slot holds.
    const elsewhere = project({ default: panelSample(pipsInst(pipsOf(4))), alt: panelSample(pipsInst(pipsOf(2)), 'panel panel-alt') });
    eq('UI-WEB-541 UI-WEB-433 two states that differ at the root class as well are distinct', OK(4), sum(await exec(elsewhere, 'check')));
    const extra = project({ default: panelSample(pipsInst(pipsOf(4))), alt: panelSample(`<i>extra</i>${pipsInst(pipsOf(2))}`) });
    eq('UI-WEB-541 UI-WEB-433 two states that differ by a node of the closed fill outside the opened slot are distinct', OK(4), sum(await exec(extra, 'check')));
    // Without the attribute the slot is closed implicitly and its content is compared as written (UI-WEB-437): the same two states are distinct.
    const implicit = project({ default: panelSample(pipsInst(pipsOf(4), '')), alt: panelSample(pipsInst(pipsOf(2), '')) });
    eq('UI-WEB-541 UI-WEB-437 without the attribute the same two states are distinct: the content of a slot closed implicitly is compared as written', OK(4), sum(await exec(implicit, 'check')));
  }

  // ---- UI-WEB-542: where the attribute is valid ----------------------------------------------------------------------------------------------------
  {
    check('UI-WEB-542 on a slot of text only the attribute is valid and changes nothing: check is clean and the instances are unchanged', (await exec(project({ default: panelSample(pipsInst('text', OPEN())) }), 'check')).code === 0);
    const textOnly = panelSample(pipsInst('text', OPEN()));
    const rt = project({ default: textOnly });
    eq('UI-WEB-542 and refresh changes nothing', REFRESHED(0, 2), sum(await exec(rt, 'refresh')));
    eq('UI-WEB-542 UI-WEB-437 and the sample is the same afterwards', textOnly, read(rt, SAMPLE('panel')));
    // Deeper: an opened slot inside a closed slot inside the closed fill, at any depth (UI-WEB-435).
    const inner = closedBox(pipsInst(pipsOf(3)));
    const deep = project({ default: panelSample(inner) });
    eq('UI-WEB-542 UI-WEB-435 an opened slot inside a closed slot nested in the closed fill is valid at any depth', OK(3), sum(await exec(deep, 'check')));
    // A slot closed implicitly (it holds an element, no attribute) holds the opened slot: valid as well (UI-WEB-437).
    const implicitOuter = `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body"><div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body">${pipsInst(pipsOf(3))}</div></div></div></div>`;
    const imp = project({ default: `<section data-ds="DS-PANEL@1" class="panel">\n  ${implicitOuter}\n</section>\n` });
    eq('UI-WEB-542 UI-WEB-437 the opened slot inside a slot that is closed implicitly in a closed fill is valid', OK(3), sum(await exec(imp, 'check')));
    // The attribute may stand where the expansion of an instance writes it from the sample of that instance (UI-WEB-544): in a screen, in the instance of the panel.
    const screen = `<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  ${closedBox(pipsInst(pipsOf(5)))}\n</section>\n`;
    const rs = project({ default: SAMPLE_DEFAULT }, { [SCREEN]: screen });
    eq('UI-WEB-544 UI-WEB-427 the attribute that the expansion of an instance writes in a screen is valid there, with any content', `${OK(4)}|${screen}`, `${sum(await exec(rs, 'check'))}|${read(rs, SCREEN)}`);
    eq('UI-WEB-544 and refresh keeps the 5 child elements', `${REFRESHED(0, 4)}|${screen}`, `${sum(await exec(rs, 'refresh'))}|${read(rs, SCREEN)}`);
  }

  // ---- UI-WEB-543, UI-WEB-544, UI-WEB-545: the refusals ----------------------------------------------------------------------------------------------
  {
    const refused = async (label, sample, line, name, reason, extra = {}) => {
      const root = project({ default: sample }, extra);
      const r = await exec(root, 'check');
      check(`${label}: check prints EMBED-OPEN-SLOT with the reason ${reason} and fails`, r.code === 1 && r.lines.includes(OPN(SAMPLE('panel'), line, name, reason)) && !r.lines.some((l) => l.startsWith('ui-web-embed: OK')), JSON.stringify(r.lines));
      return root;
    };
    // The value is not the slot name of its node.
    await refused('UI-WEB-543 UI-WEB-401 another name', panelSample(pipsInst(pipsOf(4), OPEN('other'))), 2, 'other', NO_RECORD);
    await refused('UI-WEB-543 an empty value prints -', panelSample(pipsInst(pipsOf(4), ' data-ds-open-slot=""')), 2, '-', NO_RECORD);
    await refused('UI-WEB-543 several names', panelSample(pipsInst(pipsOf(4), ' data-ds-open-slot="items items"')), 2, 'items items', NO_RECORD);
    const noSlot = panelSample(`<div data-ds="DS-PIPS@1" class="pips" data-ds-state="default"${OPEN('items')}>Empty</div>`);
    await refused('UI-WEB-543 UI-WEB-542 the root of a nested instance at a place of the closed fill that carries no data-ds-slot', noSlot, 2, 'items', NO_RECORD);
    const plainNode = panelSample(`<b${OPEN('items')}>x</b>`);
    await refused('UI-WEB-543 UI-WEB-542 a plain element that is no slot record of a nested instance is no place of the attribute', plainNode, 2, 'items', OUTSIDE);
    // The element also carries data-ds-closed-slot, whatever its value.
    await refused('UI-WEB-543 a node that is closed and opened', panelSample(pipsInst(pipsOf(4), ` data-ds-closed-slot="items"${OPEN()}`)), 2, 'items', BOTH);
    const bothOther = project({ default: panelSample(pipsInst(pipsOf(4), ` data-ds-closed-slot="zz"${OPEN()}`)) });
    const bo = await exec(bothOther, 'check');
    check('UI-WEB-543 the closed attribute with another value is judged on its own by UI-WEB-401 and the node is closed and opened as well', bo.lines.includes(`EMBED-CLOSED-SLOT ${SAMPLE('panel')}:2 zz ${NO_RECORD}`) && bo.lines.includes(OPN(SAMPLE('panel'), 2, 'items', BOTH)), JSON.stringify(bo.lines));
    // A place that is no place of UI-WEB-542: the own markup, an open fill, the content of an opened slot, the root of the sample.
    await refused('UI-WEB-543 UI-WEB-542 the own markup of the element', `<section data-ds="DS-PANEL@1" class="panel">\n  <div class="panel__body" data-ds-slot="body"${OPEN('body')}>own</div>\n</section>\n`, 2, 'body', OUTSIDE);
    await refused('UI-WEB-543 UI-WEB-542 the root of the sample', `<section data-ds="DS-PANEL@1" class="panel" data-ds-slot="body"${OPEN('body')}>own</section>\n`, 1, 'body', OUTSIDE);
    await refused('UI-WEB-543 UI-WEB-542 a nested instance outside every closed fill, in an open fill', `<section data-ds="DS-PANEL@1" class="panel">\n  ${pipsInst(pipsOf(2))}\n</section>\n`, 2, 'items', OUTSIDE);
    await refused('UI-WEB-543 UI-WEB-542 a nested instance in the content of an ordinary open slot of a nested instance', `<section data-ds="DS-PANEL@1" class="panel">\n  <div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body">${pipsInst(pipsOf(2))}</div></div>\n</section>\n`, 2, 'items', OUTSIDE);
    const inOpened = `<section data-ds="DS-PANEL@1" class="panel">\n  ${closedBox(pipsInst(`<div data-ds="DS-PIPS@1" class="pips" data-ds-state="default" data-ds-slot="items"${OPEN()}>${pipsOf(2)}</div>`))}\n</section>\n`;
    await refused('UI-WEB-543 UI-WEB-542 UI-WEB-538 inside the content of an opened slot', inOpened, 2, 'items', OUTSIDE);
    // The place wins over the value, and the closed-and-opened reason wins over the name.
    await refused('UI-WEB-543 the reason of the place wins over the value', `<section data-ds="DS-PANEL@1" class="panel">\n  <div class="panel__body" data-ds-slot="body"${OPEN('zz')}>own</div>\n</section>\n`, 2, 'zz', OUTSIDE);
    // Outside the sample of the element (UI-WEB-544): a hand-written nested instance in a fill and the markup of a screen outside the instances.
    const screenOutside = `<div class="screen__row" data-ds-slot="items"${OPEN()}><i>x</i></div>\n`;
    const rsOut = project({ default: SAMPLE_DEFAULT }, { [SCREEN]: screenOutside });
    check('UI-WEB-544 UI-WEB-543 on the markup of a screen outside the instances it is refused with the reason outside a closed fill', (await exec(rsOut, 'check')).lines.includes(OPN(SCREEN, 1, 'items', OUTSIDE)), JSON.stringify((await exec(rsOut, 'check')).lines));
    const handWritten = `<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  ${closedBox(pipsInst(pipsOf(2)))}\n</section>\n`;
    const rsHand = project({ default: panelSample(pipsInst(pipsOf(4), '')) }, { [SCREEN]: handWritten });
    const hand = await exec(rsHand, 'check');
    check('UI-WEB-544 UI-WEB-543 on the record of an instance in a screen, where the sample of its element writes the attribute nowhere, it is refused', hand.lines.includes(OPN(SCREEN, 2, 'items', OUTSIDE)), JSON.stringify(hand.lines));
    const handFill = `<main data-ds="DS-PAGE@1" class="page">\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n    <div class="x" data-ds-slot="y">\n${pipsInst(pipsOf(2))}\n    </div>\n  </section>\n</main>\n`;
    const rsFill = project({ default: panelSample(pipsInst(pipsOf(4), '')) }, { [PAGE]: handFill });
    check('UI-WEB-544 UI-WEB-543 a nested instance written by hand in a fill of another instance, the sample of its element writing none there, is refused', (await exec(rsFill, 'check')).lines.includes(OPN(PAGE, 4, 'items', OUTSIDE)), JSON.stringify((await exec(rsFill, 'check')).lines));

    // One line for each element, sorted with the other findings, fails the run with no OK line, and `refresh` prints it, writes no correction and leaves the file.
    const twice = panelSample(`${pipsInst(pipsOf(2), OPEN('a'))}${pipsInst(pipsOf(2), OPEN('b'))}`);
    const rt = project({ default: twice });
    const tr = await exec(rt, 'check');
    check('UI-WEB-543 one line for each element that carries a refused attribute', tr.lines.filter((l) => l.startsWith('EMBED-OPEN-SLOT')).length === 2, JSON.stringify(tr.lines));
    const stale = project({ default: panelSample(pipsInst(pipsOf(4), OPEN('other'))) }, { [PAGE]: onPage(panelInst(pipsInst(pipsOf(2), ''))) });
    const before = read(stale, SAMPLE('panel'));
    const rf = await exec(stale, 'refresh');
    check('UI-WEB-545 UI-WEB-373 refresh prints the line, fails, and leaves the sample as it is', rf.code === 1 && rf.lines.includes(OPN(SAMPLE('panel'), 2, 'other', NO_RECORD)) && read(stale, SAMPLE('panel')) === before, JSON.stringify(rf.lines));
    check('UI-WEB-545 UI-WEB-154 the sample of the other file is still rewritten: the page keeps its text but the panel instance there is EMBED-SOURCE-UNPARSABLE and left alone', rf.lines.some((l) => l.startsWith('EMBED-SOURCE-UNPARSABLE ') && l.includes(`${PAGE}:3 DS-PANEL default`)), JSON.stringify(rf.lines));

    // An instance that reaches the sample is EMBED-SOURCE-UNPARSABLE, a copy is CONVERT-UNMATCHED with the reason `sample unusable: open slot refused: <reason>`.
    const bad = panelSample(pipsInst(pipsOf(4), OPEN('other')));
    const instance = onPage(panelInst(pipsInst(pipsOf(2)), 'default'));
    const rb = project({ default: bad }, { [PAGE]: instance });
    const bl = (await exec(rb, 'check')).lines;
    eq('UI-WEB-545 UI-WEB-182 UI-WEB-403 an instance of the element that reaches the sample is EMBED-SOURCE-UNPARSABLE, the reason that of the refused element', `EMBED-SOURCE-UNPARSABLE ${PAGE}:3 DS-PANEL default ${SAMPLE('panel')} open slot refused: ${NO_RECORD}`, bl.find((l) => l.startsWith('EMBED-SOURCE-UNPARSABLE ') && l.includes(`${PAGE}:3`)));
    const rc = project({ default: bad }, { [PAGE]: onPage(copyPanel(pipsOf(2))) });
    const cr = await exec(rc, 'convert');
    check('UI-WEB-545 UI-WEB-205 UI-WEB-263 a copy of the element is CONVERT-UNMATCHED with the reason `sample unusable: open slot refused: <reason>`', cr.lines.includes(`CONVERT-UNMATCHED ${PAGE}:3 DS-PANEL sample unusable: open slot refused: ${NO_RECORD}`), JSON.stringify(cr.lines));
    check('UI-WEB-545 and the copy of the panel is left as it is (the nested copies of the box and the pips, whose samples are sound, are converted on their own)', read(rc, PAGE).includes('<section data-ds="DS-PANEL@1" class="panel">\n'), read(rc, PAGE));
    // The first refused element in document order; on one element a refused closed slot comes before a refused open slot.
    const order = project({ default: panelSample(pipsInst(pipsOf(4), ` data-ds-closed-slot="zz"${OPEN()}`)) }, { [PAGE]: instance });
    eq('UI-WEB-545 UI-WEB-403 on one element a refused closed slot comes before a refused open slot in the reason', `EMBED-SOURCE-UNPARSABLE ${PAGE}:3 DS-PANEL default ${SAMPLE('panel')} closed slot refused: ${NO_RECORD}`, (await exec(order, 'check')).lines.find((l) => l.startsWith('EMBED-SOURCE-UNPARSABLE ') && l.includes(`${PAGE}:3`)));
    const docOrder = project({ default: `<section data-ds="DS-PANEL@1" class="panel">\n  <p class="panel__row" data-ds-open-slot="body">row</p>\n  ${closedBox(pipsInst(pipsOf(4), ' data-ds-closed-slot="zz"'))}\n</section>\n` }, { [PAGE]: instance });
    eq('UI-WEB-545 the first refused element in document order gives the reason: an open slot here comes before the closed one', `EMBED-SOURCE-UNPARSABLE ${PAGE}:3 DS-PANEL default ${SAMPLE('panel')} open slot refused: ${OUTSIDE}`, (await exec(docOrder, 'check')).lines.find((l) => l.startsWith('EMBED-SOURCE-UNPARSABLE ') && l.includes(`${PAGE}:3`)));
    // `--elements`, `--only` and `--release` narrow nothing, and the line has no debt form.
    const rn = project({ default: bad });
    const narrowed = await exec(rn, 'check', '--only', 'DS-BOX');
    check('UI-WEB-545 UI-WEB-372 --only narrows nothing: the samples of every element are judged', narrowed.lines.includes(OPN(SAMPLE('panel'), 2, 'other', NO_RECORD)), JSON.stringify(narrowed.lines));
    check('UI-WEB-545 UI-WEB-164 --release adds no debt form: the line is the same and fails the run', (await exec(rn, 'check', '--release')).lines.includes(OPN(SAMPLE('panel'), 2, 'other', NO_RECORD)));
    // Cleared by removing the attribute: the sample is a source again.
    const cleared = project({ default: panelSample(pipsInst(pipsOf(4), '')) });
    eq('UI-WEB-543 the refusal is cleared by removing the attribute', OK(2), sum(await exec(cleared, 'check')));
  }

  // ---- UI-WEB-546, UI-WEB-547: the attribute in an instance of several states -------------------------------------------------------------------------
  {
    const inst = (names) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="${names}">\nX\n</section>\n</main>\n`;
    const CONFLICT = (place, s1, s2, names = `${s1},${s2}`, attr = 'data-ds-open-slot') => `EMBED-STATE-CONFLICT ${PAGE}:3 DS-PANEL ${names} attribute ${place} ${attr} ${s1} ${s2}`;
    const panelOf = (content, attr, root = 'panel') => panelSample(pipsInst(content, attr), root);
    const conflictOf = (r) => r.lines.find((l) => l.startsWith('EMBED-STATE-CONFLICT'));
    const slotPath = 'root.0.0.0';
    // The marks of a combination are those of the composed result: the states agree on the attribute, and the combination is clean.
    const agree = { default: panelOf(pipsOf(4), ''), a: panelOf(pipsOf(4), OPEN(), 'panel panel-a'), b: panelOf(pipsOf(4), OPEN(), 'panel panel-b') };
    const ra = project(agree, { [PAGE]: inst('a b') });
    check('UI-WEB-546 UI-WEB-221 states that agree on the attribute compose with no conflict', conflictOf(await exec(ra, 'check')) === undefined, JSON.stringify((await exec(ra, 'check')).lines));
    await exec(ra, 'refresh');
    check('UI-WEB-546 UI-WEB-225 the composed result carries the attribute: the instance of the combination holds it, after the record', read(ra, PAGE).includes(`data-ds-slot="items"${OPEN()}`), read(ra, PAGE));
    // A state that adds or removes the attribute, and another that changes the content of that slot element (UI-WEB-547).
    const base = { default: panelOf(pipsOf(4), ''), a: panelOf(pipsOf(4), OPEN(), 'panel panel-a'), b: panelOf(pipsOf(4) + '<i>x</i>', '', 'panel panel-b') };
    const added = await exec(project(base, { [PAGE]: inst('a b') }), 'check');
    check('UI-WEB-547 UI-WEB-428 a state that adds the attribute and another that changes what the slot holds are EMBED-STATE-CONFLICT at the slot element', conflictOf(added) !== undefined && conflictOf(added).includes(` attribute ${slotPath} data-ds-open-slot a b`), JSON.stringify(added.lines));
    const removedBy = { default: panelOf(pipsOf(4), OPEN()), a: panelOf(pipsOf(4), '', 'panel panel-a'), b: panelOf(pipsOf(4) + '<i>x</i>', OPEN(), 'panel panel-b') };
    const rm = await exec(project(removedBy, { [PAGE]: inst('a b') }), 'check');
    check('UI-WEB-547 a state that removes the attribute and another that changes what the slot holds are in conflict as well', conflictOf(rm) !== undefined && conflictOf(rm).includes(` attribute ${slotPath} data-ds-open-slot a b`), JSON.stringify(rm.lines));
    eq('UI-WEB-547 UI-WEB-222 the pair is named in the order of the palette whatever order the instance writes, the state field as written', CONFLICT(slotPath, 'a', 'b', 'b,a'), conflictOf(await exec(project(base, { [PAGE]: inst('b a') }), 'check')));
    const text = { default: panelOf('text', OPEN()), a: panelOf('text', '', 'panel panel-a'), b: panelOf('other', OPEN(), 'panel panel-b') };
    check('UI-WEB-547 a text that a state changes inside the slot element is a change of what it holds', conflictOf(await exec(project(text, { [PAGE]: inst('a b') }), 'check')) !== undefined);
    // No instance clears it: filling the opened slot does not help (UI-WEB-547, UI-WEB-223).
    const filled = inst('a b').replace('X', pipsInst(pipsOf(2), ''));
    const fl = await exec(project(base, { [PAGE]: filled }), 'check');
    check('UI-WEB-547 UI-WEB-223 an instance that fills the slot clears nothing: the conflict stays', fl.lines.some((l) => l.startsWith('EMBED-STATE-CONFLICT') && l.includes(`attribute ${slotPath} data-ds-open-slot a b`)), JSON.stringify(fl.lines));
    const keep = project(base, { [PAGE]: inst('a b') });
    const was = read(keep, PAGE);
    await exec(keep, 'refresh');
    eq('UI-WEB-547 UI-WEB-222 refresh leaves the instance untouched with the conflict', was, read(keep, PAGE));
    // The same states without a change of the attribute are no conflict at it.
    const plain = { default: panelOf(pipsOf(4), OPEN()), a: panelOf(pipsOf(4), OPEN(), 'panel panel-a'), b: panelOf(pipsOf(4) + '<i>x</i>', OPEN(), 'panel panel-b') };
    check('UI-WEB-547 two states that neither add nor remove the attribute and change the content are no conflict at it', !(await exec(project(plain, { [PAGE]: inst('a b') }), 'check')).lines.some((l) => l.includes('data-ds-open-slot')));
    // convert reports a set of conflicting states as `states conflict at <place>`.
    const cp = project(base, { [PAGE]: onPage(`<section data-ds="DS-PANEL@1" class="panel panel-a panel-b">\n  <div data-ds="DS-BOX@1" class="box"><div class="box__body"><div data-ds="DS-PIPS@1" class="pips">${pipsOf(4)}<i>x</i></div></div></div>\n</section>`) });
    const copyText = read(cp, PAGE);
    const cr = await exec(cp, 'convert');
    eq('UI-WEB-547 UI-WEB-236 UI-WEB-429 a copy that only the combination of the conflicting states would match is CONVERT-UNMATCHED with the exact reason, the conflicting pair in the order of the palette', `CONVERT-UNMATCHED ${PAGE}:3 DS-PANEL states conflict at attribute ${slotPath} data-ds-open-slot: a,b`, cr.lines.find((l) => l.startsWith('CONVERT-UNMATCHED') && l.includes(' DS-PANEL ')));
    check('UI-WEB-547 UI-WEB-222 and the tool picks no side: no CONVERT-COPY for the panel and its copy is left as written', !cr.lines.some((l) => l.startsWith('CONVERT-COPY') && / DS-PANEL /.test(l)) && read(cp, PAGE).includes('<section data-ds="DS-PANEL@1" class="panel panel-a panel-b">\n') && copyText.includes('<section data-ds="DS-PANEL@1" class="panel panel-a panel-b">\n'), JSON.stringify(cr.lines));
  }

  // ---- UI-WEB-538, UI-WEB-540: a copy inside the content of an opened slot is the instance's own, judged as in any open fill --------------------------------
  {
    // In the sample of the panel: an unmarked copy of the tip that holds a text mark inside the opened slot is plain markup of the instance's own, no mark of the panel,
    // so refresh reports it as a copy with no state (inside a closed fill it would pass as a mark, UI-WEB-334).
    const bareTip = '<a data-ds="DS-TIP@1" class="tip" data-ds-text="label">Tip</a>';
    const inSample = project({ default: panelSample(pipsInst(`${pipsOf(2)}${bareTip}`)) });
    eq('UI-WEB-538 UI-WEB-334 an unmarked copy that holds a mark inside the content of an opened slot is no mark of the panel: EMBED-NO-STATE', `1 EMBED-NO-STATE ${SAMPLE('panel')}:2 DS-TIP`, sum(await exec(inSample, 'refresh')).replace(/\|.*$/, ''));
    // In an instance written in a page: the unmarked copy in the opened content is a copy to judge, converted on its own (UI-WEB-540, UI-WEB-212), and the instance is kept.
    const written = onPage(panelInst(pipsInst(`${pip(1)}<a data-ds="DS-TIP@1" class="tip">Tip</a>`)));
    const root = project({ default: SAMPLE_DEFAULT }, { [PAGE]: written });
    const r = await exec(root, 'convert');
    eq('UI-WEB-540 UI-WEB-212 a copy of the tip inside the opened content of an instance is converted on its own', `0|DS-TIP default|${SUMMARY(0, 1, 0, 0)}`, `${r.code}|${copies(r)}|${summaryOf(r)}`);
    eq('UI-WEB-540 and the instance of the panel around it is untouched', onPage(panelInst(pipsInst(`${pip(1)}<a data-ds="DS-TIP@1" class="tip" data-ds-state="default">Tip</a>`))), read(root, PAGE));
  }

  // ---- UI-WEB-540, UI-WEB-546: convert matches a copy at the opened slot against a set of several states --------------------------------------------------
  {
    const TAIL = '<i class="tail">t</i>';
    const states = { default: panelSample(pipsInst(pipsOf(4))), a: panelSample(pipsInst(pipsOf(4)), 'panel panel-a'), b: panelSample(`${pipsInst(pipsOf(4))}${TAIL}`, 'panel panel-b') };
    const copyOf = (n, cls, tail) => onPage(`<section data-ds="DS-PANEL@1" class="${cls}">\n  <div data-ds="DS-BOX@1" class="box"><div class="box__body"><div data-ds="DS-PIPS@1" class="pips">${pipsOf(n)}</div>${tail}</div></div>\n</section>`);
    for (const [what, n, cls, tail, names] of [['the set of the states a and b', 3, 'panel panel-a panel-b', TAIL, 'a b'], ['the state a', 7, 'panel panel-a', '', 'a'], ['the state b', 0, 'panel panel-b', TAIL, 'b']]) {
      const root = project(states, { [PAGE]: copyOf(n, cls, tail) });
      const r = await exec(root, 'convert');
      check(`UI-WEB-540 UI-WEB-232 a copy with ${n} child elements at the opened slot that equals ${what} converts to it and nothing is unmatched`, copies(r).startsWith(`DS-PANEL ${names.replace(' ', ',')}`) && unmatched(r).length === 0, JSON.stringify(r.lines));
      const written = read(root, PAGE);
      check(`UI-WEB-540 UI-WEB-546 the instance of ${what} carries the ${n} child elements and the attribute once`, written.includes(`data-ds-state="${names}"`) && written.includes(pipsInst(pipsOf(n))) && (written.match(/data-ds-open-slot/g) || []).length === 1, written);
      eq(`UI-WEB-540 check is clean on it, and a second convert and a refresh change nothing (${what})`, `${OK(8)}|0 ${SUMMARY(0, 0, 0, 0)}|${REFRESHED(0, 8)}|${written}`, `${sum(await exec(root, 'check'))}|${sum(await exec(root, 'convert'))}|${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    }
  }

  // ---- UI-DSG-128 to UI-DSG-131: the text the layer gives the Designer ----------------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const section = style.slice(style.indexOf('<!-- id: embedded -->'));
    check('UI-DSG-128 the text tells to write data-ds-open-slot="<name>" on the slot element of a nested instance inside a closed fill, with the name of the data-ds-slot of that element', /write `data-ds-open-slot="<name>"` on the slot element of the nested instance/.test(section) && /one slot name equal to the `data-ds-slot` name of that same element/.test(section));
    check('UI-DSG-128 it says when: instances are meant to fill the slot with any number of child elements, as a data-driven list does', /any number of child elements, as a data-driven list does, write `data-ds-open-slot/.test(section));
    check('UI-DSG-128 it says that the slot is then a mark: an instance fills it with any content, refresh keeps it and check finds no drift there', /an instance fills it with any content/.test(section) && /`refresh` keeps that content and writes the rest of the closed fill from the sample, `check` finds no drift there/.test(section));
    check('UI-DSG-128 it says that the nested instances inside the content are the instance\'s own and no marks of the element', /the nested instances inside the content are the instance's own and no marks of the element/.test(section));
    check('UI-DSG-128 it says that convert lets a copy hold any content there, writes it into the new instance, and that no command writes the attribute', /`convert` lets a copy hold any content there, so a copy with another count of child elements still matches, and writes it into the new instance/.test(section) && /No command writes `data-ds-open-slot`/.test(section));
    check('UI-DSG-131 the text says that inside a closed fill a slot passes through only when its content is text only or its element carries data-ds-open-slot, and is otherwise closed implicitly', /only when its content in the sample is text only, with no child element at all \(tagged `data-ds` or not\), or when its element carries `data-ds-open-slot`/.test(section));
    check('UI-DSG-131 it says that the slot is opened by the attribute alone, never by what it holds, and a slot that holds elements and carries no attribute stays closed', /by the attribute alone, never by what the slot holds/.test(section) && /stays closed/.test(section));
    check('UI-DSG-129 the text says what EMBED-OPEN-SLOT is printed for, with the three reasons', section.includes('`EMBED-OPEN-SLOT <file>:<line> <name> <reason>`') && section.includes('`outside a closed fill`') && section.includes('`closed and opened on one node`') && section.includes('`no slot record of that name on the node`'));
    check('UI-DSG-129 it says how each is cleared, that the line fails check and refresh, that refresh never edits the sample, and that the sample is unusable as a source with a reason that begins open slot refused', /removing one of the two attributes/.test(section) && /`refresh` never edits a sample for it/.test(section) && /begins `open slot refused:`/.test(section));
    check('UI-DSG-129 it says that on a slot of text only the attribute is valid and changes nothing', /On a slot whose content is text only the attribute is valid and changes nothing/.test(section));
    check('UI-DSG-130 the text says that the neutral form empties the opened slot, so two states that differ only inside it are EMBED-STATE-INDISTINCT, cleared by a change outside it', /two states of an element that differ only inside it, in a text or in a number of child elements, are `EMBED-STATE-INDISTINCT`/.test(section) && /each state of the element needs a change of its own elsewhere/.test(section));
    check('UI-DSG-130 it says that the attribute is an attribute of a state sample like any other, that two states that write it differently or a state that adds or removes it while another changes what the slot holds give EMBED-STATE-CONFLICT that an instance never clears', /`data-ds-open-slot` is an attribute of a state sample like any other/.test(section) && /which an instance never clears/.test(section));
  }

  finish('ui-web-embed open slot (data-ds-open-slot on a slot of a nested instance inside a closed fill: the slot is a mark of the element with any content, refresh keeps it and check reports no drift, convert matches any content there and writes it, the neutral form empties it, EMBED-OPEN-SLOT and its refusals, the sample that is no source, the combinations of states, no change without the attribute, the text the Designer reads)');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
