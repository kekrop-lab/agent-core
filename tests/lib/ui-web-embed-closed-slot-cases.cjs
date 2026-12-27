// tests/lib/ui-web-embed-closed-slot-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the slot of a nested instance that the sample of
// an element fills itself (facts UI-WEB-397 to UI-WEB-406, UI-WEB-419, UI-DSG-83 to UI-DSG-85, UI-DSG-89, and the facts they edit, named in the
// label of each case: UI-WEB-176, UI-WEB-178, UI-WEB-185, UI-WEB-193, UI-WEB-330, UI-WEB-331, UI-WEB-335, UI-DSG-80, UI-DSG-81): the attribute
// `data-ds-closed-slot="<name>"` on the slot element of a nested instance in the sample of an element makes the fill the own markup of that
// element, so `EMBED-STATE-INDISTINCT` judges it, `refresh` keeps it and an instance of the element lists no fill for it, while the marks of the
// nested instances inside the fill stay marks of the element, told by their node and never by their name: an instance keeps its values at them,
// paired by node, a value that pairs with no node falls back to the default of the sample, the neutral form empties them, `convert` treats them as
// places of the element, and a closed slot inside a closed fill follows the same rules (UI-WEB-430 to UI-WEB-436, UI-DSG-91 to UI-DSG-93); a refused attribute
// is `EMBED-CLOSED-SLOT <file>:<line> <name> <reason>`, and outside the sample of its element it stands only where the expansion of an instance
// writes it (UI-WEB-427); in an instance of several states it composes as any attribute and conflicts with a change of the slot's content
// (UI-WEB-426, UI-WEB-428, UI-WEB-429); `convert` keeps the attribute and never writes it. The fixture is a project of neutral
// elements (a panel, a box that the panel embeds, a page), a screen and a layout; no Storybook, no browser. The command runs in process.
// Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const { prove } = require('./ui-web-embed-tail-proof.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page');
const SCREEN_DIR = 'src/features/main/screens/home';
const SCREEN = `${SCREEN_DIR}/design/samples/default.html`;
const LAYOUT_DIR = 'src/app/layouts/main';
const LAYOUT = `${LAYOUT_DIR}/design/samples/default.html`;

// A panel sample: the root with its classes and the inner markup; the line of the start tag is 1 and the inner markup starts on line 2.
const panel = (inner, root = 'panel') => `<section data-ds="DS-PANEL@1" class="${root}">\n${inner}\n</section>\n`;
// The box: a label (a text mark) and a body (a slot). A panel embeds it as an instance, so its marks pass through the panel.
const BOX = '<div data-ds="DS-BOX@1" class="box"><span class="box__label" data-ds-text="label">Box</span><div class="box__body" data-ds-slot="body">Empty</div></div>\n';
const CLOSED = (name = 'body') => ` data-ds-closed-slot="${name}"`;
// The expansion of an instance of the box with the label and the body written; `attr` is what the panel writes on the slot element after the
// record (the refreshed form, so the sample is no drift): nothing passes the slot through, CLOSED() closes it.
const box = (label, body, attr = '') => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label" data-ds-text="label">${label}</span><div class="box__body" data-ds-slot="body"${attr}>${body}</div></div>`;
const closedBox = (label, body) => box(label, body, CLOSED());
// The tray: its root is itself the slot, so a panel that embeds it passes the record of the root through.
const TRAY = '<div data-ds="DS-TRAY@1" class="tray" data-ds-slot="items">Empty</div>\n';
const tray = (body, attr = '') => `<div data-ds="DS-TRAY@1" class="tray" data-ds-state="default" data-ds-slot="items"${attr}>${body}</div>`;
// The pair: two boxes whose slots carry one name, so the pair marks neither (UI-WEB-335) and the records at them stay the boxes' own.
const PAIR_SAMPLE = `<div data-ds="DS-PAIR@1" class="pair">${box('One', 'a')}${box('Two', 'b')}</div>\n`;
const pair = (attr) => `<div data-ds="DS-PAIR@1" class="pair" data-ds-state="default">${box('One', 'a', attr)}${box('Two', 'b')}</div>`;
// The note: a title that no entry marks and a slot, so a copy that differs in the title makes `convert` infer a mark. The duo: a box instance whose
// records pass through the duo, so the slot of the box is a slot of the duo.
const NOTE = '<div data-ds="DS-NOTE@1" class="note"><b class="note__title">Title</b><div class="note__body" data-ds-slot="body">Empty</div></div>\n';
const DUO = `<div data-ds="DS-DUO@1" class="duo">${box('One', 'a')}</div>\n`;
// The tip and the link: a nested instance in a closed fill that owns an attribute (`data-x`) and one that overrides a text-valued attribute
// (`title`), for the marks that are no text or slot (UI-WEB-430).
const TIP = '<a data-ds="DS-TIP@1" class="tip" data-ds-attr="data-x" data-x="none">Tip</a>\n';
const LINK = '<a data-ds="DS-LINK@1" class="link" href="#" title="Go" data-ds-text="title@title">Link</a>\n';
const EXTRA = { tray: TRAY, pair: PAIR_SAMPLE, note: NOTE, duo: DUO, tip: TIP, link: LINK };

function passport(id, dir, states) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}

// `states` maps a state of the panel to its sample text; `files` replaces or adds files by repo-relative path (null removes one).
function project(states, files = {}, extras = false) {
  const root = tmp('ui-web-embed-closed-slot');
  // `extras`: true adds the tray and the pair, a list of names adds those of EXTRA (each adds the instances of its own sample to the counts).
  const wanted = extras === true ? ['tray', 'pair'] : (extras || []);
  for (const [dir, id, names] of [['panel', 'DS-PANEL', Object.keys(states)], ['box', 'DS-BOX', ['default']], ['page', 'DS-PAGE', ['default']]].concat(wanted.map((w) => [w, `DS-${w.toUpperCase()}`, ['default']]))) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), names));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
  }
  for (const [name, text] of Object.entries(states)) put(root, SAMPLE('panel', name), text);
  put(root, SAMPLE('box'), BOX);
  for (const w of wanted) put(root, SAMPLE(w), EXTRA[w]);
  put(root, PAGE, '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n');
  put(root, `${SCREEN_DIR}/design/home.json`, { level: 'screen', route: '/', layout: 'main', builtFrom: ['DS-PAGE'], states: [{ name: 'default', sample: SCREEN }] });
  put(root, SCREEN, '<div class="screen__row"><i>x</i></div>\n');
  put(root, `${LAYOUT_DIR}/design/main.json`, { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: LAYOUT }] });
  put(root, LAYOUT, '<div class="layout__side"><i>x</i></div>\n');
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(files)) {
    if (content === null) fs.rmSync(path.join(root, ...rel.split('/')), { force: true });
    else put(root, rel, content);
  }
  return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function execOnly(root, command, ...extra) {
  try {
    const r = await embed.run(embed.parseArgs([command, '--root', root, ...extra]));
    return { code: r.code, lines: r.lines };
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, lines: [e.message] };
    throw e;
  }
}
async function exec(root, command, ...extra) {
  const r = await execOnly(root, command, ...extra);
  if (command === 'check') await prove(root, r.lines, async (copy) => (await execOnly(copy, 'check', ...extra)).lines, check);
  return r;
}
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
// UI-WEB-666: the tail of a pair that closing the slot of the box would separate.
const TAIL = '; the samples differ only inside slot "body" of DS-BOX: data-ds-closed-slot="body" on it, directly behind data-ds-slot, in every state sample makes that content part of the state';
const IND = (second, s1, s2, line = 1) => `EMBED-STATE-INDISTINCT ${SAMPLE('panel', second)}:${line} DS-PANEL ${s1} ${s2}`;
const CLS = (rel, line, name, reason) => `EMBED-CLOSED-SLOT ${rel}:${line} ${name} ${reason}`;
const NO_RECORD = 'no slot record of that name on the node';
const OUTSIDE = 'outside a passed-through place';
const OK = (n) => `ui-web-embed: OK (${n} checked, 0 unmarked)`;
const NO_DRIFT = (n) => `0 ui-web-embed: OK (0 refreshed, ${n} unchanged)`;
const PAIR = (attr) => ({ default: panel(`  ${box('Box', 'A', attr)}`), loading: panel(`  ${box('Box', 'B', attr)}`) });
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;

(async () => {
  // ---- UI-WEB-397, UI-WEB-398, UI-WEB-399, UI-WEB-400, UI-WEB-404: the reproduction ----------------------------------------------------------
  {
    const without = project(PAIR(''));
    eq('UI-WEB-400 UI-WEB-330 UI-WEB-335 without the attribute the slot passes through as on master: two states that differ only in its content are EMBED-STATE-INDISTINCT', `1 ${IND('loading', 'default', 'loading', 1)}${TAIL}`, sum(await exec(without, 'check')));
    const root = project(PAIR(CLOSED()));
    eq('UI-WEB-397 UI-WEB-400 with data-ds-closed-slot the same two states are distinct and check is clean (an instance of the box in each sample, both unchanged)', `0 ${OK(2)}`, sum(await exec(root, 'check')));
    const before = `${read(root, SAMPLE('panel', 'default'))}|${read(root, SAMPLE('panel', 'loading'))}`;
    eq('UI-WEB-399 UI-WEB-178 UI-WEB-154 refresh changes nothing: the record and the attribute stay on the node, the fill stays', '0 ui-web-embed: OK (0 refreshed, 2 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-399 a second refresh changes nothing either', '0 ui-web-embed: OK (0 refreshed, 2 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-399 UI-WEB-404 neither sample is written by the runs', before, `${read(root, SAMPLE('panel', 'default'))}|${read(root, SAMPLE('panel', 'loading'))}`);
    eq('UI-WEB-404 convert leaves the attribute in place and writes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(root, 'convert')));
    eq('UI-WEB-404 UI-WEB-193 the samples are the same after convert', before, `${read(root, SAMPLE('panel', 'default'))}|${read(root, SAMPLE('panel', 'loading'))}`);
    eq('UI-WEB-404 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(root, 'convert')));
    eq('UI-WEB-404 the tree is clean after convert', `0 ${OK(2)}`, sum(await exec(root, 'check')));
  }

  // ---- UI-WEB-399: the nested instance is rewritten with the attribute, and the fill is X's own markup -------------------------------------
  {
    // The author wrote the record and the attribute and let the label of the box drift: refresh rewrites the box and keeps the fill.
    const stale = '<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label">OLD</span><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">A</div></div>';
    const root = project({ default: panel(`  ${stale}`) });
    eq('UI-WEB-399 UI-WEB-161 an instance of the box in the sample that drifted is reported by check', `1 EMBED-DRIFT ${SAMPLE('panel')}:2 DS-BOX default`, sum(await exec(root, 'check')));
    eq('UI-WEB-399 refresh rewrites it', '0 ui-web-embed: OK (1 refreshed, 0 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-399 UI-WEB-178 UI-WEB-332 the expansion keeps the record and writes the attribute straight after it, with the fill as written', panel(`  ${closedBox('Box', 'A')}`).replace(' data-ds-text="label"', ''), read(root, SAMPLE('panel')));
    eq('UI-WEB-399 and a second refresh is a no-op', '0 ui-web-embed: OK (0 refreshed, 1 unchanged)', sum(await exec(root, 'refresh')));
    // The same with the attribute missing: the instance is a plain pass-through and is not given one (UI-WEB-397: no command writes it).
    const open = project({ default: panel(`  ${box('Box', 'A')}`) });
    await exec(open, 'refresh');
    await exec(open, 'convert');
    eq('UI-WEB-397 no command infers or writes the attribute: refresh and convert leave a sample without it as it is', panel(`  ${box('Box', 'A')}`), read(open, SAMPLE('panel')));
    // A nested instance whose slot content is not the default is kept as it stands, instances in the fill included.
    const nested = panel(`  ${closedBox('Box', box('Inner', 'deep', ''))}`);
    const deep = project({ default: nested });
    eq('UI-WEB-399 UI-WEB-190 UI-WEB-430 an instance in the fill of a closed slot is judged on its own and stays, its marks being marks of the panel', `0 ${OK(2)}`, sum(await exec(deep, 'check')));
    // The record of the inner label is lost: the inner instance is drift and goes back to the default of the box.
    const stale2 = project({ default: nested.replace('<span class="box__label" data-ds-text="label">Inner</span>', '<span class="box__label">Inner</span>') });
    eq('UI-WEB-399 UI-WEB-190 and one that drifted there is rewritten by refresh, the record and the attribute of the slot kept', '0 ui-web-embed: OK (1 refreshed, 1 unchanged)', sum(await exec(stale2, 'refresh')));
    eq('UI-WEB-399 the sample is the refreshed one', nested.replace(' data-ds-text="label">Inner<', '>Box<'), read(stale2, SAMPLE('panel')));
  }

  // ---- UI-WEB-398, UI-WEB-399, UI-WEB-178: an instance of the element, in a screen and in a page -----------------------------------------
  {
    const states = { default: panel(`  ${closedBox('Box', 'A')}`) };
    const root = project(states, { [PAGE]: '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\nX\n</section>\n</main>\n' });
    eq('UI-WEB-399 UI-WEB-161 an instance of the panel that lacks the expansion is drift', `1 EMBED-DRIFT ${PAGE}:3 DS-PANEL default`, sum(await exec(root, 'check')));
    eq('UI-WEB-399 refresh writes the expansion', '0 ui-web-embed: OK (1 refreshed, 1 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-399 UI-WEB-178 the expansion of the panel writes the markup of the box as the sample holds it, the record and the attribute on the node', `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  ${closedBox('Box', 'A')}\n</section>\n</main>\n`, read(root, PAGE));
    eq('UI-WEB-399 a second refresh is a no-op and check is clean', '0 ui-web-embed: OK (0 refreshed, 2 unchanged)', sum(await exec(root, 'refresh')));
    // A change of the fill in the sample reaches every instance.
    put(root, SAMPLE('panel'), panel(`  ${closedBox('Box', 'Z')}`));
    eq('UI-WEB-399 a change of the fill in the sample of the panel makes its instance drift', `1 EMBED-DRIFT ${PAGE}:3 DS-PANEL default`, sum(await exec(root, 'check')));
    await exec(root, 'refresh');
    check('UI-WEB-399 and refresh carries it to the instance', read(root, PAGE).includes('data-ds-closed-slot="body">Z</div>'));
    // UI-WEB-398: the closed slot is no mark of the panel, so an instance that fills it has no place for it.
    const filled = project(states, { [PAGE]: '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  <div data-ds-slot="body">mine</div>\n</section>\n</main>\n' });
    eq('UI-WEB-398 UI-WEB-181 an instance of the panel that fills the closed name is EMBED-NO-SLOT, as for a slot the sample does not mark', `1 EMBED-NO-SLOT ${PAGE}:3 DS-PANEL default body`, sum(await exec(filled, 'check')));
    const before = read(filled, PAGE);
    await exec(filled, 'refresh');
    eq('UI-WEB-398 and refresh leaves that instance untouched', before, read(filled, PAGE));
    // The same name in the panel's own markup is a mark of the panel, and the closed name is no mark: the two never meet.
    const both = project({ default: panel(`  <div class="panel__body" data-ds-slot="body">own</div>\n  ${closedBox('Box', 'A')}`) }, { [PAGE]: '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  <div class="panel__body" data-ds-slot="body">mine</div>\n  ' + closedBox('Box', 'A') + '\n</section>\n</main>\n' });
    eq('UI-WEB-398 UI-WEB-338 a closed name that the panel also marks on its own markup is no clash: the instance fills the own mark and the closed fill stays the panel\'s', `0 ${OK(2)}`, sum(await exec(both, 'check')));
    // Two nested instances may each close a slot of one name, and a passed-through slot of the same name elsewhere is still a mark (count of one).
    const two = project({ default: panel(`  ${closedBox('One', 'A')}\n  ${closedBox('Two', 'B')}`) });
    eq('UI-WEB-398 UI-WEB-335 two nested instances may each close a slot of one name', `0 ${OK(2)}`, sum(await exec(two, 'check')));
    const mixed = project({ default: panel(`  ${closedBox('One', 'A')}\n  ${box('Two', 'B')}`) }, { [PAGE]: '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  ' + closedBox('One', 'A') + '\n  ' + box('Two', 'mine') + '\n</section>\n</main>\n' });
    eq('UI-WEB-398 UI-WEB-335 UI-WEB-330 a closed slot takes no part in the count: the same name passed through once is a mark of the panel, and the instance fills it', `0 ${OK(3)}`, sum(await exec(mixed, 'check')));
  }

  // ---- UI-WEB-400: only the fill of a closed slot is unemptied -------------------------------------------------------------------------------
  {
    // A text that the panel passes through from the box still empties: two states that differ in it only are indistinct, closed slot or not.
    const text = { default: panel(`  ${box('One', 'A', CLOSED())}`), loading: panel(`  ${box('Two', 'A', CLOSED())}`) };
    eq('UI-WEB-400 UI-WEB-391 a pair that differs only in a passed-through text is still indistinct when another slot is closed', `1 ${IND('loading', 'default', 'loading')}`, sum(await exec(project(text), 'check')));
    // The attribute is compared as a mark: a state that closes the slot and one that does not differ at a place no instance owns.
    const some = { default: panel(`  ${box('Box', 'A', CLOSED())}`), loading: panel(`  ${box('Box', 'A')}`) };
    eq('UI-WEB-400 UI-WEB-396 a state that closes the slot and one that passes it through are distinct', `0 ${OK(2)}`, sum(await exec(project(some), 'check')));
    // A fill of a closed slot that differs only in white space is a difference too: it is compared as written.
    const ws = { default: panel(`  ${box('Box', 'A', CLOSED())}`), loading: panel(`  ${box('Box', 'A ', CLOSED())}`) };
    eq('UI-WEB-400 the fill is compared as written', `0 ${OK(2)}`, sum(await exec(project(ws), 'check')));
    eq('UI-WEB-400 UI-WEB-393 --only and --elements narrow nothing of it: the pair stays distinct', `0 ${OK(2)}`, sum(await exec(project(PAIR(CLOSED())), 'check', '--only', 'DS-BOX')));
  }

  // ---- UI-WEB-401, UI-WEB-402: every refusal prints its line, fails the run, and refresh leaves the file as it is -----------------------------
  const slotAt = (attr, rest = '') => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label" data-ds-text="label">Box</span><div class="box__body" data-ds-slot="body"${attr}>A</div>${rest}</div>`;
  const refusals = {
    'another name': [panel(`  ${slotAt(' data-ds-closed-slot="other"')}`), 'other', NO_RECORD],
    'several names': [panel(`  ${slotAt(' data-ds-closed-slot="body other"')}`), 'body other', NO_RECORD],
    'a name that holds the slot name and another one': [panel(`  ${slotAt(' data-ds-closed-slot="other body"')}`), 'other body', NO_RECORD],
    'an empty value': [panel(`  ${slotAt(' data-ds-closed-slot=""')}`), '-', NO_RECORD],
    'no value at all': [panel(`  ${slotAt(' data-ds-closed-slot')}`), '-', NO_RECORD],
    'a value of white space only': [panel(`  ${slotAt(' data-ds-closed-slot="  "')}`), '-', NO_RECORD],
    'an element with no data-ds-slot': [panel(`  <div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label" data-ds-text="label" data-ds-closed-slot="label">Box</span><div class="box__body" data-ds-slot="body">A</div></div>`), 'label', NO_RECORD],
    'the own markup of the element (a slot of its own)': [panel('  <div class="panel__body" data-ds-slot="body" data-ds-closed-slot="body">own</div>'), 'body', OUTSIDE],
    'the own markup of the element (no slot at all)': [panel('  <p class="panel__row" data-ds-closed-slot="body">row</p>'), 'body', OUTSIDE],
    'the root of the sample': ['<section data-ds="DS-PANEL@1" class="panel" data-ds-slot="body" data-ds-closed-slot="body">\n  <p>row</p>\n</section>\n', 'body', OUTSIDE],
    'inside the fill of a slot of a nested instance (the name is right)': [panel(`  ${slotAt('').replace('>A</div>', '><b data-ds-slot="k" data-ds-closed-slot="k">z</b></div>')}`), 'k', OUTSIDE],
    'inside the fill of a slot of a nested instance (the name is wrong, so both reasons hold and the place wins)': [panel(`  ${slotAt('').replace('>A</div>', '><b data-ds-slot="k" data-ds-closed-slot="j">z</b></div>')}`), 'j', OUTSIDE],
    'an empty value on an empty slot name (two equal empty names are no name)': [panel('  <div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label" data-ds-text="label">Box</span><div class="box__body" data-ds-slot="" data-ds-closed-slot="">A</div></div>'), '-', NO_RECORD],
    'an unmarked copy of the box that carries no record (the place is right, the slot is missing)': [panel('  <div data-ds="DS-BOX@1" class="box"><span class="box__label" data-ds-closed-slot="x">Box</span></div>'), 'x', NO_RECORD],
  };
  for (const [what, [text, name, reason]] of Object.entries(refusals)) {
    const root = project({ default: text });
    const line = CLS(SAMPLE('panel'), 2, name, reason);
    const rootLine = what.startsWith('the root') ? CLS(SAMPLE('panel'), 1, name, reason) : line;
    const checked = await exec(root, 'check');
    check(`UI-WEB-401 UI-WEB-402 check prints the line for ${what}`, checked.lines.includes(rootLine), JSON.stringify(checked.lines));
    eq(`UI-WEB-402 UI-WEB-162 it fails the run with no ok line for ${what}`, '1 false', `${checked.code} ${checked.lines.some((l) => l.startsWith('ui-web-embed: OK'))}`);
    const before = read(root, SAMPLE('panel'));
    const refreshed = await exec(root, 'refresh');
    check(`UI-WEB-402 refresh prints the same line for ${what}`, refreshed.lines.includes(rootLine), JSON.stringify(refreshed.lines));
    eq(`UI-WEB-402 UI-WEB-373 refresh exits 1 and leaves the sample byte for byte as it is for ${what}`, `1 ${before}`, `${refreshed.code} ${read(root, SAMPLE('panel'))}`);
    eq(`UI-WEB-401 exactly one line of that kind is printed for ${what}`, '1', String(refreshed.lines.filter((l) => l.startsWith('EMBED-CLOSED-SLOT')).length));
  }
  {
    // One line for each element that carries a refused attribute: two such elements in one file are two lines, in the order of the sort.
    const text = panel(`  ${slotAt(' data-ds-closed-slot="x"')}\n  ${slotAt(' data-ds-closed-slot=""')}`);
    const r = await exec(project({ default: text }), 'check');
    eq('UI-WEB-401 UI-WEB-162 two refused elements in one file print two lines, sorted with the other findings', [CLS(SAMPLE('panel'), 2, '-', NO_RECORD), CLS(SAMPLE('panel'), 2, 'x', NO_RECORD)].length, r.lines.filter((l) => l.startsWith('EMBED-CLOSED-SLOT')).length);
    check('UI-WEB-401 each at the start tag of its own element', r.lines.includes(CLS(SAMPLE('panel'), 2, 'x', NO_RECORD)) && r.lines.includes(CLS(SAMPLE('panel'), 3, '-', NO_RECORD)), JSON.stringify(r.lines));
    eq('UI-WEB-162 UI-WEB-402 the lines come out sorted', JSON.stringify([...r.lines].sort()), JSON.stringify(r.lines));
  }
  {
    // A valid attribute at a place the sample lets a mark pass through is never refused, whatever the other attributes of the element.
    const root = project({ default: panel(`  ${box('Box', 'A', ' class="y"' + CLOSED())}`) });
    check('UI-WEB-401 a valid attribute after other attributes of the element is no refusal', !(await exec(root, 'check')).lines.some((l) => l.startsWith('EMBED-CLOSED-SLOT')));
    // The slot name is compared after the trim of HTML white space on both sides, as the names of UI-WEB-175 are.
    const spaced = project({ default: panel(`  <div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label" data-ds-text="label">Box</span><div class="box__body" data-ds-slot=" body " data-ds-closed-slot="body ">A</div></div>`) });
    check('UI-WEB-397 UI-WEB-175 the two names are compared as names, trimmed', !(await exec(spaced, 'check')).lines.some((l) => l.startsWith('EMBED-CLOSED-SLOT')));
  }
  {
    // A screen and a layout: the attribute on their own markup is outside a passed-through place; the line is at that element.
    const root = project(PAIR(CLOSED()), {
      [SCREEN]: '<div class="screen__row"><i>x</i></div>\n<p data-ds-slot="s" data-ds-closed-slot="s">y</p>\n',
      [LAYOUT]: '<div class="layout__side" data-ds-closed-slot="side"><i>x</i></div>\n',
    });
    const r = await exec(root, 'check');
    eq('UI-WEB-401 UI-WEB-402 the attribute in a screen sample and in a layout sample is refused as outside a passed-through place, at its element', JSON.stringify([CLS(LAYOUT, 1, 'side', OUTSIDE), CLS(SCREEN, 2, 's', OUTSIDE)]), JSON.stringify(r.lines.filter((l) => l.startsWith('EMBED-CLOSED-SLOT'))));
    const before = `${read(root, SCREEN)}|${read(root, LAYOUT)}`;
    const f = await exec(root, 'refresh');
    eq('UI-WEB-402 refresh prints them and leaves both files as they are', `1 ${before}`, `${f.code} ${read(root, SCREEN)}|${read(root, LAYOUT)}`);
    // An instance written in a screen carries the attribute in its expansion and is no refusal there (UI-WEB-399).
    const inst = project({ default: panel(`  ${closedBox('Box', 'A')}`) }, { [SCREEN]: '<div class="screen__row"><i>x</i></div>\n' });
    put(inst, SCREEN, '<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\nX\n</section>\n');
    await exec(inst, 'refresh');
    eq('UI-WEB-399 UI-WEB-402 an instance of the panel in a screen carries the attribute of its expansion and the screen is no refusal', `0 ${OK(2)}`, sum(await exec(inst, 'check')));
  }
  {
    // The judgement reads every state sample of every palette element, an instance or none, and no option narrows it.
    const root = project({ default: panel('  <p>row</p>'), loading: panel(`  ${slotAt(' data-ds-closed-slot="x"')}`) });
    const line = CLS(SAMPLE('panel', 'loading'), 2, 'x', NO_RECORD);
    for (const args of [[], ['--only', 'DS-PAGE'], ['--only', 'DS-PAGE:default'], ['--release']]) {
      check(`UI-WEB-402 UI-WEB-372 check ${args.join(' ')} still prints the line for a state sample that no instance reaches`, (await exec(root, 'check', ...args)).lines.includes(line));
    }
    for (const args of [[], ['--only', 'DS-PAGE'], ['--only', 'DS-PAGE:default']]) {
      check(`UI-WEB-402 refresh ${args.join(' ')} prints it too`, (await exec(root, 'refresh', ...args)).lines.includes(line));
    }
    put(root, 'listed.txt', 'DS-PAGE\n');
    check('UI-WEB-402 UI-WEB-163 --elements of another element narrows nothing of it', (await exec(root, 'check', '--elements', path.join(root, 'listed.txt'))).lines.includes(line));
    eq('UI-WEB-402 the line has no debt form: the exit status stays 1 with --release', '1', String((await exec(root, 'check', '--release')).code));
    // The instances of the other samples are still rewritten by refresh (UI-WEB-154).
    put(root, PAGE, '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label">OLD</span></div>\n</main>\n');
    const r = await exec(root, 'refresh');
    check('UI-WEB-402 UI-WEB-154 the instances of the other samples are still rewritten', read(root, PAGE).includes('<span class="box__label">Box</span>'));
    check('UI-WEB-402 and the line stands', r.lines.includes(line) && r.code === 1);
  }

  // ---- UI-WEB-403: a sample with a refused attribute is no source ------------------------------------------------------------------------------
  {
    const bad = panel(`  ${slotAt(' data-ds-closed-slot="other"')}`);
    const instance = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\nX\n</section>\n</main>\n';
    const root = project({ default: bad }, { [PAGE]: instance });
    const r = await exec(root, 'check');
    eq('UI-WEB-403 UI-WEB-182 an instance of the element that reaches the sample is EMBED-SOURCE-UNPARSABLE, the reason that of the first refused element', `EMBED-SOURCE-UNPARSABLE ${PAGE}:3 DS-PANEL default ${SAMPLE('panel')} closed slot refused: ${NO_RECORD}`, r.lines.find((l) => l.startsWith('EMBED-SOURCE-UNPARSABLE ') && l.includes(`${PAGE}:3`)));
    eq('UI-WEB-403 and the line of the sample itself stands with it', 'true', String(r.lines.includes(CLS(SAMPLE('panel'), 2, 'other', NO_RECORD))));
    const outside = project({ default: panel('  <p class="panel__row" data-ds-closed-slot="body">row</p>\n  ' + slotAt(' data-ds-closed-slot="zz"')) }, { [PAGE]: instance });
    eq('UI-WEB-403 the reason is that of the first refused element in document order: the own markup comes first here', `EMBED-SOURCE-UNPARSABLE ${PAGE}:3 DS-PANEL default ${SAMPLE('panel')} closed slot refused: ${OUTSIDE}`, (await exec(outside, 'check')).lines.find((l) => l.startsWith('EMBED-SOURCE-UNPARSABLE ') && l.includes(`${PAGE}:3`)));
    // A copy of the element that reaches the sample is CONVERT-UNMATCHED with the reason `sample unusable: <reason>`.
    const copy = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel">\n  <p>x</p>\n</section>\n</main>\n';
    const cv = project({ default: bad }, { [PAGE]: copy });
    const out = await exec(cv, 'convert');
    check('UI-WEB-403 UI-WEB-205 UI-WEB-263 a copy of the element is CONVERT-UNMATCHED with the reason `sample unusable: closed slot refused: <reason>`', out.lines.includes(`CONVERT-UNMATCHED ${PAGE}:3 DS-PANEL sample unusable: closed slot refused: ${NO_RECORD}`), JSON.stringify(out.lines));
    eq('UI-WEB-403 and the copy is left as it is', copy, read(cv, PAGE));
  }

  // ---- UI-WEB-404, UI-WEB-193, UI-WEB-419: convert --------------------------------------------------------------------------------------------
  {
    // An element tagged with data-ds that carries the attribute and no data-ds-state is left as it is and reported as marks without a state.
    const page = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <div data-ds="DS-BOX@1" class="box" data-ds-closed-slot="body"><span class="box__label">Box</span></div>\n</main>\n';
    const root = project({ default: panel('  <p>row</p>') }, { [PAGE]: page });
    eq('UI-WEB-419 UI-WEB-193 UI-WEB-404 an element with data-ds and data-ds-closed-slot and no data-ds-state is CONVERT-UNMATCHED with the reason marks without a state', `1 CONVERT-UNMATCHED ${PAGE}:3 DS-BOX marks without a state|${SUMMARY(0, 0, 1, 0)}`, sum(await exec(root, 'convert')));
    eq('UI-WEB-419 and it is left as it is', page, read(root, PAGE));
    // The other four marks give the same reason; the instance itself is skipped with no line and a copy in its fill is judged (UI-WEB-419).
    const inst = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  <div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label" data-ds-text="label">Box</span><div class="box__body" data-ds-slot="body">A</div></div>\n</section>\n</main>\n';
    const r2 = project({ default: panel(`  <div class="panel__body" data-ds-slot="body">own</div>`) }, { [PAGE]: inst });
    eq('UI-WEB-419 UI-WEB-212 an instance is skipped with no line', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(r2, 'convert')));
  }
  {
    // A copy of the box in the sample of the panel whose slot element carries the attribute: it is no difference, and the instance that
    // convert writes keeps the attribute, with the record written before it (UI-WEB-404, UI-WEB-194).
    const copy = (attr) => `<div data-ds="DS-BOX@1" class="box"><span class="box__label">Box</span><div class="box__body"${attr}>A</div></div>`;
    const root = project({ default: panel(`  ${copy(CLOSED())}`) });
    const r = await exec(root, 'convert');
    eq('UI-WEB-404 UI-WEB-194 UI-WEB-204 a copy of the box whose slot element carries the attribute is converted, the attribute kept and the record written before it', `0 ${SUMMARY(0, 1, 0, 0)}`, `${r.code} ${r.lines.filter((l) => l.startsWith('ui-web-embed: convert')).join('|')}`);
    eq('UI-WEB-404 the instance holds the attribute where the expansion writes it, so check is clean at once', 'true', String(read(root, SAMPLE('panel')).includes(closedBox('Box', 'A').replace(' data-ds-text="label"', '')) &&(await exec(root, 'check')).code === 0));
    eq('UI-WEB-404 a refresh after it changes nothing', '0 ui-web-embed: OK (0 refreshed, 1 unchanged)', sum(await exec(root, 'refresh')));
    // The content equal to the default is a fill all the same when the attribute is there: the record that the attribute needs comes with it.
    const dflt = project({ default: panel('  <div data-ds="DS-BOX@1" class="box"><span class="box__label">Box</span><div class="box__body" data-ds-closed-slot="body">Empty</div></div>') });
    await exec(dflt, 'convert');
    eq('UI-WEB-404 UI-WEB-176 a copy whose closed slot holds the default content still gets the record of the fill, so the attribute never stands alone', panel('  <div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label">Box</span><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">Empty</div></div>'), read(dflt, SAMPLE('panel')));
    // The same copy without the attribute is converted without one: the tool never writes it.
    const plain = project({ default: panel(`  ${copy('')}`) });
    await exec(plain, 'convert');
    check('UI-WEB-404 UI-WEB-397 a copy without the attribute is converted without one', !read(plain, SAMPLE('panel')).includes('data-ds-closed-slot'));
    // An attribute on an element that is no slot of the box is a difference at an attribute no sample declares, and a copy is unmatched.
    const other = project({ default: panel(`  <div data-ds="DS-BOX@1" class="box"><span class="box__label" data-ds-closed-slot="label">Box</span><div class="box__body">A</div></div>`) });
    const o = await exec(other, 'convert');
    check('UI-WEB-404 an attribute at an element that is no slot of the sample is not forgiven: the copy stays unmatched at that attribute', o.lines.some((l) => l.startsWith('CONVERT-UNMATCHED') && l.endsWith('attribute data-ds-closed-slot')), JSON.stringify(o.lines));
    // A copy that differs at a text no entry marks makes convert infer the mark (the walk in the mode that infers): the attribute at the slot is
    // no difference there either, and the instance holds it after the record.
    const note = (attr) => `<div data-ds="DS-NOTE@1" class="note"><b class="note__title">Other</b><div class="note__body"${attr}>A</div></div>`;
    const inferred = project({ default: panel(`  ${note(CLOSED())}`) }, {}, ['note']);
    const io = await exec(inferred, 'convert');
    check('UI-WEB-404 UI-WEB-199 a copy whose other text differs, so a mark is inferred, is converted with the attribute at its slot', io.code === 0 && io.lines.some((l) => l.startsWith('CONVERT-COPY')) && io.lines.some((l) => l.startsWith('CONVERT-MARK')), JSON.stringify(io.lines));
    check('UI-WEB-404 and the instance has the record and then the attribute at the slot', read(inferred, SAMPLE('panel')).includes('<div class="note__body" data-ds-slot="body" data-ds-closed-slot="body">A</div>'), read(inferred, SAMPLE('panel')));
    eq('UI-WEB-404 and the tree is check-clean after a refresh', '0', String((await exec(inferred, 'refresh')).code + (await exec(inferred, 'check')).code));
    // The slot of the box comes to the duo through its nested instance (a passed-through record): a copy of the duo that carries the attribute at
    // that slot is converted as well, and the attribute stays in the instance.
    const duoCopy = `<div data-ds="DS-DUO@1" class="duo">${box('One', 'a', CLOSED())}</div>`;
    const through = project({ default: panel(`  ${duoCopy}`) }, {}, ['duo']);
    const to = await exec(through, 'convert');
    check('UI-WEB-404 UI-WEB-330 a copy whose slot passes through a nested instance, with the attribute there, is converted', to.code === 0 && to.lines.some((l) => l.startsWith('CONVERT-COPY') && l.endsWith('DS-DUO default')), JSON.stringify(to.lines));
    eq('UI-WEB-404 the attribute is kept at that slot, and check is clean', 'true|0', `${read(through, SAMPLE('panel')).includes('data-ds-slot="body" data-ds-closed-slot="body">a</div>')}|${(await exec(through, 'check')).code}`);
    // The attribute written before the other attributes of the slot element is no difference (UI-WEB-479): the copy converts, and the attribute is
    // written where the expansion writes it, after the record (UI-WEB-481).
    const early = project({ default: panel('  <div data-ds="DS-BOX@1" class="box"><span class="box__label">Box</span><div data-ds-closed-slot="body" class="box__body">A</div></div>') });
    const eo = await exec(early, 'convert');
    check('UI-WEB-404 UI-WEB-479 a copy with the attribute ahead of the class of its slot element is converted', eo.code === 0 && eo.lines.some((l) => l.startsWith('CONVERT-COPY')), JSON.stringify(eo.lines));
    check('UI-WEB-404 UI-WEB-481 and its slot element is written in the order of the expansion: class, record, attribute', read(early, SAMPLE('panel')).includes('<div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">A</div>'), read(early, SAMPLE('panel')));
    eq('UI-WEB-404 UI-WEB-482 and check is clean, a second convert changes nothing', '0|0', `${(await exec(early, 'check')).code}|${(await exec(early, 'convert')).code}`);
  }

  // ---- UI-WEB-178, UI-WEB-399: the root of a nested instance may be the slot, and a record that is no mark of the panel keeps its attribute ----
  {
    const states = { default: panel(`  ${tray('A', CLOSED('items'))}`), loading: panel(`  ${tray('B', CLOSED('items'))}`) };
    const root = project(states, {}, true);
    eq('UI-WEB-178 UI-WEB-397 UI-WEB-400 a nested instance whose root is the slot: two states that differ only in its closed fill are distinct and check is clean (the pair sample of the project holds two instances too)', `0 ${OK(4)}`, sum(await exec(root, 'check')));
    eq('UI-WEB-399 and refresh changes nothing', '0 ui-web-embed: OK (0 refreshed, 4 unchanged)', sum(await exec(root, 'refresh')));
    check('UI-WEB-400 without the attribute the same pair is indistinct', (await exec(project({ default: panel(`  ${tray('A')}`), loading: panel(`  ${tray('B')}`) }, {}, true), 'check')).lines.includes(`${IND('loading', 'default', 'loading')}; the samples differ only inside slot "items" of DS-TRAY: data-ds-closed-slot="items" on it, directly behind data-ds-slot, in every state sample makes that content part of the state`));
    // The record and the attribute of the root come after the state, in that order, whatever order the author wrote them in.
    const askew = project({ default: panel('  <div data-ds="DS-TRAY@1" class="tray" data-ds-closed-slot="items" data-ds-state="default" data-ds-slot="items">A</div>') }, {}, true);
    await exec(askew, 'refresh');
    eq('UI-WEB-178 UI-WEB-399 the expansion writes the record of the root and then the attribute, after the state', panel(`  ${tray('A', CLOSED('items'))}`), read(askew, SAMPLE('panel')));
    // A record that the nested instance keeps as its own, no mark of the panel (the pair of boxes writes the name twice), carries the attribute too.
    const own = project({ default: panel(`  ${pair(CLOSED())}`) }, {}, true);
    eq('UI-WEB-399 UI-WEB-339 UI-WEB-335 a closed slot at a record that is no mark of the panel stays in the expansion: check is clean and refresh changes nothing', `0 ${OK(3)}|0 ui-web-embed: OK (0 refreshed, 3 unchanged)`, `${sum(await exec(own, 'check'))}|${sum(await exec(own, 'refresh'))}`);
    const lost = project({ default: panel(`  ${pair('')}`.replace('class="box__body" data-ds-slot="body">a', 'class="box__body" data-ds-slot="body" data-ds-closed-slot="body">a')) }, {}, true);
    check('UI-WEB-399 the attribute at such a record is not lost by a refresh of the instance that carries it', (await exec(lost, 'refresh')).code === 0 && read(lost, SAMPLE('panel')).includes('data-ds-closed-slot="body">a</div>'));
  }
  {
    // An unmarked copy that holds only a closed slot holds no mark of the panel (UI-WEB-334, UI-WEB-398): it is no plain markup there.
    const copy = (attr) => `<div data-ds="DS-BOX@1" class="box"><div class="box__body" data-ds-slot="body"${attr}>A</div></div>`;
    const closed = await exec(project({ default: panel(`  ${copy(CLOSED())}`) }), 'refresh');
    check('UI-WEB-398 UI-WEB-334 a copy whose only record is a closed slot is EMBED-NO-STATE on refresh', closed.lines.includes(`EMBED-NO-STATE ${SAMPLE('panel')}:2 DS-BOX`), JSON.stringify(closed.lines));
    const open = await exec(project({ default: panel(`  ${copy('')}`) }), 'refresh');
    check('UI-WEB-334 the same copy with the slot passed through holds a mark of the panel and is plain markup', !open.lines.some((l) => l.startsWith('EMBED-NO-STATE')), JSON.stringify(open.lines));
  }

  // ---- UI-WEB-405, UI-WEB-406, UI-WEB-330, UI-WEB-331, UI-WEB-335, UI-WEB-185, UI-WEB-176: the places around a closed slot -------------------------
  {
    // UI-WEB-405: the slot element is no part of its fill, a node inside the fill belongs to the nearest instance of the fill: a text mark
    // written in the fill of a nested instance is no mark of the panel, closed slot or not.
    const filled = (attr) => panel(`  ${slotAt(attr).replace('>A</div>', '><i data-ds-text="inner">z</i></div>')}`);
    eq('UI-WEB-405 UI-WEB-330 UI-WEB-430 a node in the fill of a closed slot whose nearest data-ds is the instance that owns the slot, no nested root inside the fill, is no mark of the panel',`0 ${OK(1)}`, sum(await exec(project({ default: filled(CLOSED()) }), 'check')));
    eq('UI-WEB-405 UI-WEB-330 and it is none either with the slot passed through', `0 ${OK(1)}`, sum(await exec(project({ default: filled('') }), 'check')));
    // UI-WEB-406: a name the sample does not mark, and a duplicate, are EMBED-NO-TARGET / EMBED-NO-SLOT.
    const states = { default: panel(`  ${closedBox('One', 'A')}\n  ${box('Two', 'B')}`) };
    const two = project(states, { [PAGE]: '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  <span data-ds-text="nope">x</span>\n</section>\n</main>\n' });
    eq('UI-WEB-406 UI-WEB-181 an entry of an instance that the sample does not mark is EMBED-NO-TARGET', `1 EMBED-NO-TARGET ${PAGE}:3 DS-PANEL default nope`, sum(await exec(two, 'check')));
    const dup = project({ default: panel(`  ${box('One', 'A')}\n  ${box('Two', 'B')}`) }, { [PAGE]: '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  <div data-ds-slot="body">x</div>\n</section>\n</main>\n' });
    eq('UI-WEB-406 UI-WEB-335 UI-WEB-189 a slot name written on two passed-through nodes is no mark, so an instance that fills it is EMBED-NO-SLOT', `1 EMBED-NO-SLOT ${PAGE}:3 DS-PANEL default body`, sum(await exec(dup, 'check')));
    // UI-WEB-185: an attribute outside the records of an instance and the attribute of UI-WEB-397 is plain markup that nothing reads: it is no
    // part of the expansion and goes at the next refresh, while the attribute of the sample stays beside it.
    const extra = project({ default: panel(`  ${box('Box', 'A', ' data-x="1"' + CLOSED())}`) });
    eq('UI-WEB-185 UI-WEB-176 a plain attribute next to the closed-slot attribute on the slot element makes the instance drift', `1 EMBED-DRIFT ${SAMPLE('panel')}:2 DS-BOX default`, sum(await exec(extra, 'check')));
    await exec(extra, 'refresh');
    eq('UI-WEB-185 UI-WEB-397 refresh drops the plain attribute and keeps the attribute of the sample and the record', panel(`  ${closedBox('Box', 'A')}`), read(extra, SAMPLE('panel')));
  }

  // ---- UI-WEB-427, UI-WEB-401: the attribute stands outside the sample of its element only where an instance's sample writes it ---------------
  {
    const own = panel('  <div class="panel__body" data-ds-slot="body">own</div>');
    // A screen: an instance of the panel with a hand-written record of the panel's own mark `body` that carries the attribute. The sample of
    // the panel writes no attribute there, so it is refused; the instance is still judged on its own.
    const screen = '<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  <div class="panel__body" data-ds-slot="body" data-ds-closed-slot="body">mine</div>\n</section>\n';
    const root = project({ default: own }, { [SCREEN]: screen });
    const r = await exec(root, 'check');
    check('UI-WEB-427 UI-WEB-401 a hand-written closed-slot attribute on a record of an instance in a screen, where the sample of its element writes none, is refused', r.lines.includes(CLS(SCREEN, 2, 'body', OUTSIDE)), JSON.stringify(r.lines));
    const f = await exec(root, 'refresh');
    eq('UI-WEB-427 UI-WEB-402 refresh prints it and leaves the screen as it is', `1 ${screen}`, `${f.code} ${read(root, SCREEN)}`);
    // The same record without the attribute is the plain fill of an own mark, no finding.
    const plainScreen = project({ default: own }, { [SCREEN]: screen.replace(' data-ds-closed-slot="body"', '') });
    check('UI-WEB-427 the same record without the attribute is no refusal', !(await exec(plainScreen, 'check')).lines.some((l) => l.startsWith('EMBED-CLOSED-SLOT')));

    // A hand-written nested instance inside the fill of another instance, in the sample of an element: the box sample writes no attribute at
    // its slot, so the attribute on its record is refused, though the name is right.
    const inFill = `<main data-ds="DS-PAGE@1" class="page">\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n    <div class="panel__body" data-ds-slot="body">\n${box('Box', 'A', CLOSED())}\n    </div>\n  </section>\n</main>\n`;
    const nested = project({ default: own }, { [PAGE]: inFill });
    const n = await exec(nested, 'check');
    check('UI-WEB-427 UI-WEB-401 UI-WEB-405 a hand-written instance in the fill of another instance carries the attribute at its record: refused, the sample of its element writes none there', n.lines.includes(CLS(PAGE, 4, 'body', OUTSIDE)), JSON.stringify(n.lines));
    const nf = await exec(nested, 'refresh');
    eq('UI-WEB-402 and refresh leaves that page as it is', `1 ${inFill}`, `${nf.code} ${read(nested, PAGE)}`);
    // The attribute that the sample of the nested instance writes itself stands in the fill, and is stable: the expansion of that instance has it.
    const written = `<main data-ds="DS-PAGE@1" class="page">\n  <div data-ds="DS-TRAY@1" class="tray" data-ds-state="default" data-ds-slot="items">\n<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\nX\n</section>\n  </div>\n</main>\n`;
    const stable = project({ default: panel(`  ${closedBox('Box', 'A')}`) }, { [PAGE]: written }, true);
    await exec(stable, 'refresh');
    check('UI-WEB-427 UI-WEB-399 the expansion of an instance in a fill writes the attribute of its own sample there', read(stable, PAGE).includes('data-ds-slot="body" data-ds-closed-slot="body">A</div>'), read(stable, PAGE));
    eq('UI-WEB-427 and it stands: check has no EMBED-CLOSED-SLOT and a second refresh changes nothing', '0|true', `${(await exec(stable, 'check')).code}|${(await exec(stable, 'refresh')).lines.every((l) => !l.startsWith('EMBED-CLOSED-SLOT'))}`);
    // An instance whose sample is no source has its own finding, and the attribute in its expansion adds none of its own.
    const broken = project({ default: '<p>no root</p>\n' }, { [SCREEN]: `<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n  ${closedBox('Box', 'A')}\n</section>\n` });
    const bl = (await exec(broken, 'check')).lines;
    check('UI-WEB-427 UI-WEB-182 an instance in a screen whose sample is no source is EMBED-SOURCE-UNPARSABLE and the attribute in it is no second finding', bl.some((l) => l.startsWith('EMBED-SOURCE-UNPARSABLE')) && !bl.some((l) => l.startsWith('EMBED-CLOSED-SLOT')), JSON.stringify(bl));
    // The own markup of the element and the screen stay refused whatever is written.
    const ownMarkup = project({ default: panel('  <div class="panel__body" data-ds-slot="body" data-ds-closed-slot="body">own</div>') });
    check('UI-WEB-427 UI-WEB-401 on the own markup of the element it is refused as outside a passed-through place', (await exec(ownMarkup, 'check')).lines.includes(CLS(SAMPLE('panel'), 2, 'body', OUTSIDE)));
  }

  // ---- UI-WEB-426, UI-WEB-428, UI-WEB-429: the attribute in an instance of several states -------------------------------------------------
  {
    const inst = (names) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="${names}">\nX\n</section>\n</main>\n`;
    const CONFLICT = (place, s1, s2, names = `${s1},${s2}`) => `EMBED-STATE-CONFLICT ${PAGE}:3 DS-PANEL ${names} attribute ${place} data-ds-closed-slot ${s1} ${s2}`;
    // The reproduction: the base closes the slot, `a` changes a class and does not close it (it removes the attribute), `b` changes the fill.
    const remove = { default: panel(`  ${closedBox('Box', 'A')}`), a: panel(`  ${box('Box', 'A')}`, 'panel panel-a'), b: panel(`  ${closedBox('Box', 'B')}`) };
    const root = project(remove, { [PAGE]: inst('a b') });
    const r = await exec(root, 'check');
    eq('UI-WEB-428 UI-WEB-426 UI-WEB-222 a state that removes the attribute and another that changes the fill of that slot are EMBED-STATE-CONFLICT at the slot element, not a silent reopening', CONFLICT('root.0.1', 'a', 'b'), r.lines.find((l) => l.startsWith('EMBED-STATE-CONFLICT')));
    const before = read(root, PAGE);
    await exec(root, 'refresh');
    eq('UI-WEB-429 refresh leaves the instance untouched with the conflict', before, read(root, PAGE));
    // An instance cannot clear it: filling the slot does not help, since a closed slot takes no fill.
    const fillIt = project(remove, { [PAGE]: inst('a b').replace('X', '<div data-ds-slot="body">mine</div>') });
    const fl = await exec(fillIt, 'check');
    check('UI-WEB-429 UI-WEB-398 an instance that fills the slot clears nothing: the conflict stays', fl.lines.some((l) => l.startsWith('EMBED-STATE-CONFLICT') && l.includes('attribute root.0.1 data-ds-closed-slot a b')), JSON.stringify(fl.lines));
    // The other direction: the base passes the slot through, `a` closes it, `b` changes the fill.
    const add = { default: panel(`  ${box('Box', 'A')}`), a: panel(`  ${closedBox('Box', 'A')}`, 'panel panel-a'), b: panel(`  ${box('Box', 'B')}`) };
    const added = await exec(project(add, { [PAGE]: inst('a b') }), 'check');
    eq('UI-WEB-428 a state that adds the attribute and another that changes the fill are in conflict as well', CONFLICT('root.0.1', 'a', 'b'), added.lines.find((l) => l.startsWith('EMBED-STATE-CONFLICT')));
    // The pair in the order of the palette, whichever order the instance names them in.
    eq('UI-WEB-428 UI-WEB-222 the pair is named in the order of the palette whatever order the instance writes, the state field as written', CONFLICT('root.0.1', 'a', 'b', 'b,a'), (await exec(project(add, { [PAGE]: inst('b a') }), 'check')).lines.find((l) => l.startsWith('EMBED-STATE-CONFLICT')));
    // A node that a state adds or removes inside the slot element counts as a change of what it holds.
    const node = { default: panel(`  ${box('Box', 'A')}`), a: panel(`  ${closedBox('Box', 'A')}`, 'panel panel-a'), b: panel(`  ${box('Box', 'A<i>x</i>')}`) };
    check('UI-WEB-428 a node a state adds inside the slot element is a change of its content too', (await exec(project(node, { [PAGE]: inst('a b') }), 'check')).lines.some((l) => l.includes('attribute root.0.1 data-ds-closed-slot a b')));
    // A node that a state removes inside the slot element, and an attribute that a state changes on a node inside it, are changes of its content too.
    const rich = (cls) => `A<i class="${cls}">x</i>`;
    const gone = { default: panel(`  ${box('Box', rich('p'))}`), a: panel(`  ${closedBox('Box', rich('p'))}`, 'panel panel-a'), b: panel(`  ${box('Box', 'A')}`) };
    check('UI-WEB-428 a node a state removes inside the slot element is a change of its content too', (await exec(project(gone, { [PAGE]: inst('a b') }), 'check')).lines.some((l) => l.includes('attribute root.0.1 data-ds-closed-slot a b')));
    const deeper = { default: panel(`  ${box('Box', rich('p'))}`), a: panel(`  ${closedBox('Box', rich('p'))}`, 'panel panel-a'), b: panel(`  ${box('Box', rich('q'))}`) };
    check('UI-WEB-428 an attribute a state changes on a node inside the slot element is a change of its content too', (await exec(project(deeper, { [PAGE]: inst('a b') }), 'check')).lines.some((l) => l.includes('attribute root.0.1 data-ds-closed-slot a b')));
    // The same states without the attribute change are no conflict, as ever.
    const plainStates = { default: panel(`  ${box('Box', rich('p'))}`), a: panel(`  ${box('Box', rich('p'))}`, 'panel panel-a'), b: panel(`  ${box('Box', rich('q'))}`) };
    check('UI-WEB-428 two states that neither add nor remove the attribute and change the content are no conflict at it', !(await exec(project(plainStates, { [PAGE]: inst('a b') }), 'check')).lines.some((l) => l.startsWith('EMBED-STATE-CONFLICT')));
    // Only one state touches the slot: composed as UI-WEB-426 says, with no conflict.
    const lone = { default: panel(`  ${closedBox('Box', 'A')}`), a: panel(`  ${box('Box', 'A')}`, 'panel panel-a'), b: panel(`  ${closedBox('Box', 'A')}`, 'panel panel-b') };
    const one = project(lone, { [PAGE]: inst('a b') });
    await exec(one, 'refresh');
    const reopened = read(one, PAGE);
    eq('UI-WEB-426 a state that removes the attribute, with the other state touching only a class: the composed result carries no attribute and check is clean', '0|false', `${(await exec(one, 'check')).code}|${reopened.includes('data-ds-closed-slot')}`);
    const fills = project(lone, { [PAGE]: inst('a b').replace('X', '<div data-ds-slot="body">mine</div>') });
    await exec(fills, 'refresh');
    eq('UI-WEB-426 and the slot is a mark of that combination: an instance of it can fill it, and the fill stands', '0|true', `${(await exec(fills, 'check')).code}|${read(fills, PAGE).includes('>mine</div>')}`);
    // Both states agree on the attribute: it is kept, with the fill of the state that changes it.
    const agree = { default: panel(`  ${closedBox('Box', 'A')}`), a: panel(`  ${closedBox('Box', 'A')}`, 'panel panel-a'), b: panel(`  ${closedBox('Box', 'B')}`) };
    const kept = project(agree, { [PAGE]: inst('a b') });
    await exec(kept, 'refresh');
    check('UI-WEB-426 UI-WEB-399 states that agree on the attribute keep it in the combination, with the fill that b changes', read(kept, PAGE).includes('data-ds-slot="body" data-ds-closed-slot="body">B</div>'), read(kept, PAGE));
    eq('UI-WEB-426 and check is clean, a second refresh a no-op', '0|0', `${(await exec(kept, 'check')).code}|${(await exec(kept, 'refresh')).code}`);
    const fillKept = project(agree, { [PAGE]: inst('a b').replace('X', '<div data-ds-slot="body">mine</div>') });
    check('UI-WEB-426 UI-WEB-398 the slot is closed in the combination, so a fill is EMBED-NO-SLOT', (await exec(fillKept, 'check')).lines.some((l) => l.startsWith('EMBED-NO-SLOT') && l.endsWith(' body')));
    // A conflict inside the fill of a closed slot is cleared by nothing either (UI-WEB-429).
    const text = { default: panel(`  ${closedBox('Box', 'A')}`), a: panel(`  ${closedBox('Box', 'B')}`, 'panel panel-a'), b: panel(`  ${closedBox('Box', 'C')}`, 'panel panel-b') };
    const inside = await exec(project(text, { [PAGE]: inst('a b').replace('X', '<div data-ds-slot="body">mine</div>') }), 'check');
    check('UI-WEB-429 two states that change the text inside the fill of a closed slot are in conflict, and a fill by the instance does not clear it', inside.lines.some((l) => l.startsWith('EMBED-STATE-CONFLICT') && l.includes(' text ')), JSON.stringify(inside.lines));
  }
  {
    // convert of a combination (UI-WEB-429, UI-WEB-236): a copy of the set whose states conflict at the attribute is unmatched; a set that agrees converts
    // and keeps the attribute, and the tool writes it into no combination.
    const copyOf = (cls) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="${cls}">\nX\n</section>\n</main>\n`;
    const remove = { default: panel(`  ${closedBox('Box', 'A')}`), a: panel(`  ${box('Box', 'A')}`, 'panel panel-a'), b: panel(`  ${closedBox('Box', 'B')}`, 'panel panel-b') };
    const root = project(remove, { [PAGE]: copyOf('panel panel-a panel-b') });
    const out = await exec(root, 'convert');
    check('UI-WEB-429 UI-WEB-236 a copy whose classes fit a set that conflicts at the attribute is CONVERT-UNMATCHED with the reason states conflict at <place>: <S1>,<S2>', out.lines.includes(`CONVERT-UNMATCHED ${PAGE}:3 DS-PANEL states conflict at attribute root.0.1 data-ds-closed-slot: a,b`), JSON.stringify(out.lines));
    eq('UI-WEB-429 and the copy is left as it is', copyOf('panel panel-a panel-b'), read(root, PAGE));
    const agree = { default: panel(`  ${closedBox('Box', 'A')}`), a: panel(`  ${closedBox('Box', 'A')}`, 'panel panel-a'), b: panel(`  ${closedBox('Box', 'B')}`, 'panel panel-b') };
    const made = project(agree, { [PAGE]: copyOf('panel').replace('class="panel"', 'class="panel" data-ds-state="a b"') });
    await exec(made, 'refresh');
    const instance = read(made, PAGE);
    const copy = project(agree, { [PAGE]: instance.replace(' data-ds-state="a b"', '') });
    const c = await exec(copy, 'convert');
    check('UI-WEB-429 UI-WEB-404 a copy of a set that agrees on the attribute is converted to the instance of the set', c.lines.some((l) => l.startsWith('CONVERT-COPY') && l.endsWith('DS-PANEL a,b')), JSON.stringify(c.lines));
    eq('UI-WEB-404 UI-WEB-429 the converted instance is the expansion: the attribute stays where it was written and the tree is check-clean', `${instance}|0`, `${read(copy, PAGE)}|${(await exec(copy, 'check')).code}`);
  }

  // ---- UI-WEB-430 to UI-WEB-436: the marks of the nested instances inside the fill of a closed slot are marks of the element --------------------
  // The fixture of the case: the panel embeds a box whose body is closed, and the fill holds two boxes of their own, each recording its label and
  // its body. The two inner labels carry one name (`label`), as does the label of the outer box, so a name could never tell the three apart.
  {
    const ONE = box('One', 'a');
    const TWO = box('Two', 'b');
    const fill2 = `${ONE}${TWO}`;
    const base = panel(`  ${closedBox('Box', fill2)}`);
    // The outer box of the panel with no record of its own label: the label of the panel's passed-through marks is then none outside the fill.
    const bareBox = (body) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label">Box</span><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">${body}</div></div>`;
    // The screen holds an instance of the panel; `refresh` writes the expansion where it holds a placeholder.
    const onPage = (inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n${inner}\n</section>\n</main>\n`;
    const fresh = (states, page, extras = false) => project(states, { [PAGE]: page }, extras);
    const settled = async (states, extras = false) => {
      const r = fresh(states, onPage('X'), extras);
      await exec(r, 'refresh');
      return r;
    };
    const DRIFT =(line = 3, id = 'DS-PANEL') => `EMBED-DRIFT ${PAGE}:${line} ${id} default`;

    // UI-WEB-430, UI-WEB-431: the case that reported it. Two nested instances of one closed fill record the same entry, and a third mark of that
    // name stands outside the fill: the three are three marks, no name is dropped, and the instance keeps every text it wrote.
    const root = await settled({ default: base });
    const expansion = read(root, PAGE);
    eq('UI-WEB-432 UI-WEB-177 the expansion of the panel writes the closed fill as the sample holds it, the marks of the inner boxes with it', onPage(`  ${closedBox('Box', fill2)}`), expansion);
    eq('UI-WEB-431 UI-WEB-335 the sample is a usable source though three nodes record `label`, and check is clean', `0 ${OK(6)}`, sum(await exec(root, 'check')));
    const mine = expansion.replace('>Box</span>', '>Outer title</span>').replace('>One</span>', '>Screen heading</span>').replace('>Two</span>', '>Screen text</span>').replace('>a</div>', '>first note</div>').replace('>b</div>', '>second note</div>');
    for (const t of ['Outer title', 'Screen heading', 'Screen text', 'first note', 'second note']) check(`UI-WEB-432 the instance of the screen writes its own value ${t}`, mine.includes(`>${t}<`));
    put(root, PAGE, mine);
    eq('UI-WEB-432 UI-WEB-161 check reports no drift for values that differ from the default at the marks', `0 ${OK(6)}`, sum(await exec(root, 'check')));
    eq('UI-WEB-432 UI-WEB-333 refresh keeps every value, each at its own node, and writes nothing', NO_DRIFT(6), sum(await exec(root, 'refresh')));
    eq('UI-WEB-432 the screen is the same bytes after refresh', mine, read(root, PAGE));
    eq('UI-WEB-432 UI-WEB-155 a second refresh changes nothing', NO_DRIFT(6), sum(await exec(root, 'refresh')));

    // Drift outside the marks is still drift, and refresh keeps the values while it writes the fill again (UI-WEB-432).
    {
      const stray = mine.replace('data-ds-closed-slot="body">', 'data-ds-closed-slot="body" data-x="1">');
      const r = fresh({ default: base }, stray);
      eq('UI-WEB-432 UI-WEB-161 a difference in the closed fill outside the marks (an attribute of the slot element) is drift', `1 ${DRIFT()}`, sum(await exec(r, 'check')));
      await exec(r, 'refresh');
      eq('UI-WEB-432 refresh writes the fill from the sample and puts the values back where they stood', mine, read(r, PAGE));
      eq('UI-WEB-432 and check is clean on the refreshed file, a second refresh a no-op', `0 ${OK(6)}|${NO_DRIFT(6)}`, `${sum(await exec(r, 'check'))}|${sum(await exec(r, 'refresh'))}`);
      const node = mine.replace('</div></div>\n</section>', '<i>x</i></div></div>\n</section>');
      eq('UI-WEB-432 UI-WEB-161 a node added to the closed fill outside the marks is drift too', `1 ${DRIFT()}`, sum(await exec(fresh({ default: base }, node), 'check')));
      const lost = mine.replace('<span class="box__label" data-ds-text="label">Screen heading</span>', '<span class="box__label">Screen heading</span>');
      eq('UI-WEB-432 UI-WEB-333 a record lost at a mark is drift as at any passed-through place, and the inner box that lost it is drift on its own', `1 ${DRIFT()}|${DRIFT(4, 'DS-BOX')}`, sum(await exec(fresh({ default: base }, lost), 'check')));
    }

    // UI-WEB-436: a value that cannot be paired falls back to the default of the sample, and is never moved to another mark.
    {
      const lone = fresh({ default: base }, onPage(`  ${closedBox('Outer', box('Mine', 'm'))}`));
      const r = await exec(lone, 'check');
      eq('UI-WEB-436 UI-WEB-161 an instance whose fill has fewer nodes than the sample is drift, never EMBED-NO-TARGET or EMBED-NO-SLOT', JSON.stringify([DRIFT()]), JSON.stringify(r.lines));
      await exec(lone, 'refresh');
      eq('UI-WEB-436 UI-WEB-432 the value at the node the instance has stays, the node it lacks gets the default, and the outer label stays its own', onPage(`  ${closedBox('Outer', `${box('Mine', 'm')}${TWO}`)}`), read(lone, PAGE));
      eq('UI-WEB-436 UI-WEB-155 and check is clean, a second refresh changes nothing', `0 ${OK(6)}|${NO_DRIFT(6)}`, `${sum(await exec(lone, 'check'))}|${sum(await exec(lone, 'refresh'))}`);
      // A record of another name at the node is no pairing by position: the default stands and the value is dropped.
      const renamed = fresh({ default: base }, mine.replace('<span class="box__label" data-ds-text="label">Screen heading</span>', '<span class="box__label" data-ds-text="other">Moved</span>'));
      // The panel is drift, and the finding for the name stands at the inner box that holds it (its sample marks no such entry), never at the panel.
      eq('UI-WEB-436 UI-WEB-431 a record of another name at the node is drift of the panel and no EMBED-NO-TARGET of it', JSON.stringify([DRIFT()]), JSON.stringify((await exec(renamed, 'check')).lines.filter((l) => l.includes(' DS-PANEL '))));
      await exec(renamed, 'refresh');
      eq('UI-WEB-436 refresh writes the default of the sample at the unpaired mark; the value is not moved to the other mark of the name', mine.replace('>Screen heading<', '>One<'), read(renamed, PAGE));
      // A node of another tag at the same position pairs nothing either.
      const retagged = fresh({ default: base }, mine.replace('<span class="box__label" data-ds-text="label">Screen heading</span>', '<b class="box__label" data-ds-text="label">Screen heading</b>'));
      await exec(retagged, 'refresh');
      eq('UI-WEB-436 a node whose tag differs is paired with no mark: the default stands', mine.replace('>Screen heading<', '>One<'), read(retagged, PAGE));
      eq('UI-WEB-436 and the second refresh is a no-op', NO_DRIFT(6), sum(await exec(retagged, 'refresh')));
      // A node at the same position under another parent pairs nothing: the identity is the whole path.
      const wrapped = fresh({ default: base }, onPage(`  ${closedBox('Box', `<p>${box('Wrapped', 'w')}</p>${box('Screen text', 'b')}`)}`));
      await exec(wrapped, 'refresh');
      eq('UI-WEB-436 UI-WEB-431 a fill with another structure is written again from the sample: the node that has no counterpart pairs nothing, the one that has keeps its value', onPage(`  ${closedBox('Box', `${ONE}${box('Screen text', 'b')}`)}`), read(wrapped, PAGE));
    }

    // UI-WEB-431: a mark of one name on a passed-through node outside the fill stays a mark by its name, apart from the marks inside the fill.
    {
      const plain = panel(`  ${box('Head', 'h')}\n  ${bareBox(fill2)}`);
      const r = await settled({ default: plain });
      const text = read(r, PAGE).replace('>Head</span>', '>Mine head</span>').replace('>One</span>', '>Mine one</span>');
      put(r, PAGE, text);
      eq('UI-WEB-431 UI-WEB-335 the mark of the name outside the fill and the mark of the same name inside it each keep their own value', `0 ${OK(7)}|${NO_DRIFT(7)}`, `${sum(await exec(r, 'check'))}|${sum(await exec(r, 'refresh'))}`);
      check('UI-WEB-431 and nothing was moved: both values stand where they were written', read(r, PAGE) === text && text.includes('>Mine head<') && text.includes('>Mine one<') && text.includes('>Two<'));
      // The name outside is a mark of the panel, so an instance may list it; the names inside the fill are no names at all (UI-WEB-406).
      const lists = fresh({ default: plain }, onPage('X').replace('X', '<span data-ds-text="label">listed</span>'));
      eq('UI-WEB-431 UI-WEB-406 an instance that lists the name outside the fill is no EMBED-NO-TARGET', JSON.stringify([DRIFT()]), JSON.stringify((await exec(lists, 'check')).lines));
    }

    // UI-WEB-433, UI-WEB-400: the neutral form. Two states that differ by an extra nested instance stay distinct, the fill being compared as written.
    {
      const extra = box('Three', 'c');
      const grown = { default: base, loading: panel(`  ${closedBox('Box', `${fill2}${extra}`)}`) };
      eq('UI-WEB-433 UI-WEB-400 two states whose closed fills differ by an extra nested instance carrying a slot are distinct, and check is clean', `0 ${OK(7)}`, sum(await exec(project(grown), 'check')));
      const grownRoot = await settled(grown);
      eq('UI-WEB-432 UI-WEB-155 the screen instance of the state with fewer nodes is clean and refresh changes nothing', `0 ${OK(10)}|${NO_DRIFT(10)}`, `${sum(await exec(grownRoot, 'check'))}|${sum(await exec(grownRoot, 'refresh'))}`);
      // The same states without the closed slot pass the fill through, so the extra node is no difference: they are indistinct, as ever.
      const openGrown = { default: panel(`  ${box('Box', fill2)}`), loading: panel(`  ${box('Box', `${fill2}${extra}`)}`) };
      eq('UI-WEB-400 without the attribute the same pair is EMBED-STATE-INDISTINCT', `1 ${IND('loading', 'default', 'loading')}${TAIL}`, sum(await exec(project(openGrown), 'check')));
      // Two states that differ only by a text or a slot content at a mark inside the fill are indistinct again (the accepted cost).
      const texts = { default: base, loading: panel(`  ${closedBox('Box', `${box('Uno', 'a')}${box('Dos', 'z')}`)}`) };
      eq('UI-WEB-433 two states that differ only by the text and the slot content at marks inside a closed fill are EMBED-STATE-INDISTINCT', `1 ${IND('loading', 'default', 'loading')}`, sum(await exec(project(texts), 'check')));
      // A text or a node outside the marks still tells them apart: the closed fill is compared as written outside the marks.
      const outside = { default: panel(`  ${closedBox('Box', `note A${fill2}`)}`), loading: panel(`  ${closedBox('Box', `note B${fill2}`)}`) };
      eq('UI-WEB-433 UI-WEB-400 a text inside the closed fill that no mark owns tells two states apart', `0 ${OK(6)}`, sum(await exec(project(outside), 'check')));
      const node = { default: base, loading: panel(`  ${closedBox('Box', `${fill2}<i>x</i>`)}`) };
      eq('UI-WEB-433 a node inside the closed fill that no mark owns tells two states apart', `0 ${OK(6)}`, sum(await exec(project(node), 'check')));
      // The mark itself is compared as written: a state whose inner box lacks the record of its label differs from one that holds it.
      const unrecorded = box('Box', 'a').replace(' data-ds-text="label"', '');
      const recorded = { default: panel(`  ${closedBox('Box', box('Box', 'a'))}`), loading: panel(`  ${closedBox('Box', unrecorded)}`) };
      eq('UI-WEB-433 UI-WEB-396 a mark that one state has and the other lacks keeps the two states distinct', `0 ${OK(4)}`, sum(await exec(project(recorded), 'check')));
    }

    // UI-WEB-435: a closed slot inside a closed fill follows the same rules; the attribute is valid there and its slot is no mark.
    {
      const deep = box('Deep', 'd');
      const nested = panel(`  ${closedBox('Box', `${closedBox('In', deep)}${ONE}`)}`);
      const r = await settled({ default: nested });
      eq('UI-WEB-435 UI-WEB-427 a closed slot inside a closed fill is valid there: no EMBED-CLOSED-SLOT, the screen is the expansion and check is clean', `0 ${OK(8)}`, sum(await exec(r, 'check')));
      const text = read(r, PAGE).replace('>Deep</span>', '>Mine deep</span>').replace('>In</span>', '>Mine in</span>').replace('>One</span>', '>Mine one</span>');
      put(r, PAGE, text);
      eq('UI-WEB-435 UI-WEB-431 the marks at any depth keep their own values, each by its node, and refresh changes nothing', `0 ${OK(8)}|${NO_DRIFT(8)}`, `${sum(await exec(r, 'check'))}|${sum(await exec(r, 'refresh'))}`);
      check('UI-WEB-435 the three texts stand where they were written', read(r, PAGE) === text && text.includes('>Mine deep<') && text.includes('>Mine in<') && text.includes('>Mine one<'));
      // The slot of the nested closed element is no mark of the panel (UI-WEB-398): an instance that fills its name has no place for it.
      const fills = fresh({ default: nested }, onPage('<div data-ds-slot="body">mine</div>'));
      check('UI-WEB-435 UI-WEB-398 the closed slots at any depth are no mark: an instance that fills their name is EMBED-NO-SLOT', (await exec(fills, 'check')).lines.includes(`EMBED-NO-SLOT ${PAGE}:3 DS-PANEL default body`));
      const states = { default: nested, loading: panel(`  ${closedBox('Box', `${closedBox('In', box('Deep', 'e'))}${ONE}`)}`) };
      eq('UI-WEB-435 UI-WEB-433 states that differ only by the slot content of a mark below a nested closed slot are indistinct', `1 ${IND('loading', 'default', 'loading')}${TAIL}`, sum(await exec(project(states), 'check')));
      const states2 = { default: nested, loading: panel(`  ${closedBox('Box', `${closedBox('In', `${deep}<i>x</i>`)}${ONE}`)}`) };
      eq('UI-WEB-435 UI-WEB-400 and a node added below a nested closed slot tells them apart', `0 ${OK(8)}`, sum(await exec(project(states2), 'check')));
    }

    // UI-WEB-430, UI-WEB-432, UI-WEB-437: a slot that is a mark inside the closed fill (its content in the sample is text only)
    // keeps the instance's content, and the instances in it are refreshed in the same run that rewrites the fill around them.
    {
      const sample = panel(`  ${closedBox('Box', box('One', 'z'))}`);
      const staleLeaf = '<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label">OLD</span><div class="box__body" data-ds-slot="body">zz</div></div>';
      const stale = onPage(`  ${closedBox('Box', box('One', staleLeaf))}`);
      const staleRoot = fresh({ default: sample }, stale);
      eq('UI-WEB-432 UI-WEB-190 an instance in the content that the screen gives such a slot is judged on its own: it alone is drift', JSON.stringify([DRIFT(4, 'DS-BOX')]), JSON.stringify((await exec(staleRoot, 'check')).lines));
      const both = stale.replace('data-ds-closed-slot="body">', 'data-ds-closed-slot="body" data-x="1">');
      const bothRoot = fresh({ default: sample }, both);
      await exec(bothRoot, 'refresh');
      const leafAfter = '<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label">Box</span><div class="box__body" data-ds-slot="body">zz</div></div>';
      eq('UI-WEB-432 UI-WEB-155 one refresh writes the fill again and refreshes the instance in the content, which the instance of the screen keeps', onPage(`  ${closedBox('Box', box('One', leafAfter))}`), read(bothRoot, PAGE));
      eq('UI-WEB-432 and the second run changes nothing', `0 ${OK(5)}|${NO_DRIFT(5)}`, `${sum(await exec(bothRoot, 'check'))}|${sum(await exec(bothRoot, 'refresh'))}`);
    }

    // UI-WEB-437: a slot inside a closed fill whose content in the sample holds any element, `data-ds` or not, is closed implicitly: no mark, no attribute; one of text only is a mark.
    {
      const sample = panel(`  ${closedBox('Box', box('One', box('Deep', 'd')))}`);
      const r = await settled({ default: sample });
      eq('UI-WEB-437 UI-WEB-431 the marks below the implicitly closed slot are marks of the panel: the screen keeps the values written at them, and the slot is no mark', `0 ${OK(6)}`, sum(await exec(r, 'check')));
      const mine = read(r, PAGE).replace('>Deep<', '>Mine deep<').replace('>One<', '>Mine one<').replace('>d</div>', '>mine body</div>');
      put(r, PAGE, mine);
      eq('UI-WEB-437 UI-WEB-432 the label of the box that holds the slot and the label and the slot content of the box in it each keep their value; the slot content of the inner box is a mark too, since its content is text only', `0 ${OK(6)}|${NO_DRIFT(6)}`, `${sum(await exec(r, 'check'))}|${sum(await exec(r, 'refresh'))}`);
      check('UI-WEB-437 and the values stand', read(r, PAGE) === mine && mine.includes('>Mine deep<') && mine.includes('>Mine one<') && mine.includes('>mine body<'));
      // The slot of the box that holds the instance is no mark: a record of the screen for it, with other content, is written again from the sample.
      const changed = fresh({ default: sample }, mine.replace('<div class="box__body" data-ds-slot="body"><div data-ds="DS-BOX@1"', '<div class="box__body" data-ds-slot="body">tail<div data-ds="DS-BOX@1"'));
      eq('UI-WEB-437 UI-WEB-399 the content of an implicitly closed slot is the panel\'s own markup: a difference in it outside the marks is drift', `1 ${DRIFT()}`, sum(await exec(changed, 'check')));
      // Judged per state sample: the same slot holding text only in one state is a mark there, and the two states are distinct (the neutral form
      // empties a slot mark, and keeps the content of a slot that holds an instance).
      const states = { default: panel(`  ${closedBox('Box', box('One', 'z'))}`), loading: sample };
      eq('UI-WEB-437 UI-WEB-433 a state whose slot holds an instance and a state whose slot holds text are distinct', `0 ${OK(5)}`, sum(await exec(project(states), 'check')));
      const same = { default: sample, loading: panel(`  ${closedBox('Box', box('Uno', box('Dos', 'e')))}`) };
      eq('UI-WEB-437 UI-WEB-433 two states that differ only by texts at the marks inside an implicitly closed slot are indistinct', `1 ${IND('loading', 'default', 'loading')}`, sum(await exec(project(same), 'check')));
      // A slot that holds a plain element (no data-ds) is closed implicitly as well: two states that differ only in it are distinct; with text only
      // (white space and a character reference allowed) the slot passes through and the two states are indistinct.
      const plainEl = { default: panel(`  ${closedBox('Box', box('One', '<i>x</i>'))}`), loading: panel(`  ${closedBox('Box', box('One', '<i>y</i>'))}`) };
      eq('UI-WEB-437 UI-WEB-433 a slot that holds a plain element is closed implicitly: two states that differ only in that element are distinct', `0 ${OK(4)}`, sum(await exec(project(plainEl), 'check')));
      const textOnly = { default: panel(`  ${closedBox('Box', box('One', ' x &amp; y '))}`), loading: panel(`  ${closedBox('Box', box('One', 'z'))}`) };
      eq('UI-WEB-437 UI-WEB-433 a slot of text only, white space and a character reference included, is a mark: the two states are indistinct', `1 ${IND('loading', 'default', 'loading')}${TAIL}`, sum(await exec(project(textOnly), 'check')));
      const plainRoot = await settled({ default: plainEl.default });
      const plainMine = read(plainRoot, PAGE).replace('>One<', '>Mine one<');
      put(plainRoot, PAGE, plainMine.replace('<i>x</i>', '<i>q</i>'));
      eq('UI-WEB-437 UI-WEB-399 the content of a slot that holds a plain element is the panel\'s own markup: a difference in it is drift, the label of its box stays the instance\'s own', `1 ${DRIFT()}`, sum(await exec(plainRoot, 'check')));
      put(plainRoot, PAGE, plainMine);
      eq('UI-WEB-437 UI-WEB-432 and the label alone is no drift', `0 ${OK(4)}`, sum(await exec(plainRoot, 'check')));
      const grown = { default: sample, loading: panel(`  ${closedBox('Box', box('One', `${box('Deep', 'd')}${box('Deep', 'd')}`))}`) };
      eq('UI-WEB-437 UI-WEB-433 and an extra instance in it tells them apart', `0 ${OK(7)}`, sum(await exec(project(grown), 'check')));
    }

    // UI-WEB-432: an instance written before the slot was closed (its record carries no attribute) keeps its values at the marks; the sample decides.
    {
      const withMark = panel(`  ${closedBox('Box', `<i>m</i>${fill2}`)}`, 'panel panel-m');
      const withLink = panel(`  ${closedBox('Box', `${fill2}${box('Link', 'l')}`)}`, 'panel panel-l');
      const states = { default: base, 'with-mark': withMark, 'with-link': withLink };
      const named = (inner, names) => onPage(inner).replace('data-ds-state="default"', `data-ds-state="${names}"`);
      for (const names of ['with-mark with-link', 'with-mark', 'with-link', 'default']) {
        const r = fresh(states, named('X', names));
        await exec(r, 'refresh');
        const settledText = read(r, PAGE);
        const mineText = settledText.replace('>One<', '>Screen heading<').replace('>Two<', '>Screen text<');
        const old = mineText.replace(' data-ds-closed-slot="body"', '');
        put(r, PAGE, old);
        eq(`UI-WEB-432 UI-WEB-161 an instance of ${names} that predates the attribute is drift, and nothing else`, `1 EMBED-DRIFT ${PAGE}:3 DS-PANEL ${names.replace(' ', ',')}`, sum(await exec(r, 'check')));
        await exec(r, 'refresh');
        eq(`UI-WEB-432 UI-WEB-436 refresh of the instance of ${names} writes the attribute and keeps both texts, each at its node of the composed result`, mineText, read(r, PAGE));
        const after = await exec(r, 'refresh');
        eq(`UI-WEB-432 UI-WEB-155 and check is clean, the second refresh of ${names} changes nothing`, '0 true', `${(await exec(r, 'check')).code} ${after.lines.some((l) => l.includes('(0 refreshed'))}`);
      }
    }

    // The two closed slots of one name, each with a nested instance that is stale at a place the instance of the panel does not own: one refresh
    // writes both (UI-WEB-432, UI-WEB-398), where a fill keyed by its name alone would keep the first.
    {
      const sample = panel(`  ${closedBox('A', box('One', 'z'))}\n  ${closedBox('B', box('Two', 'z'))}`);
      const staleLeaf = '<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label">OLD</span><div class="box__body" data-ds-slot="body">zz</div></div>';
      const r = fresh({ default: sample }, onPage(`  ${closedBox('A', box('One', staleLeaf))}\n  ${closedBox('B', box('Two', staleLeaf))}`));
      const found = (await exec(r, 'check')).lines.filter((l) => l.startsWith('EMBED-DRIFT'));
      eq('UI-WEB-432 UI-WEB-190 the panel is clean and both stale instances are drift of their own', 2, found.length);
      await exec(r, 'refresh');
      check('UI-WEB-432 UI-WEB-398 one refresh refreshes the instances in both closed fills of one name', !read(r, PAGE).includes('>OLD<'), read(r, PAGE));
      eq('UI-WEB-432 and check is clean, a second refresh a no-op', `0 ${OK(9)}|${NO_DRIFT(9)}`, `${sum(await exec(r, 'check'))}|${sum(await exec(r, 'refresh'))}`);
    }

    // UI-WEB-438: a conflict at a mark inside a closed fill is not cleared by the value that the instance carries there.
    {
      const mk = (label, cls) => panel(`  ${closedBox('Box', box(label, 'a'))}`, cls);
      const states = { default: mk('One', 'panel'), a: mk('Aa', 'panel panel-a'), b: mk('Bb', 'panel panel-b') };
      const names = 'a b';
      const withValue = onPage(`  ${closedBox('Box', box('Mine', 'a'))}`).replace('data-ds-state="default"', `data-ds-state="${names}"`);
      const r = fresh(states, withValue);
      const c = await exec(r, 'check');
      check('UI-WEB-438 UI-WEB-429 an instance that carries a value at the mark is EMBED-STATE-CONFLICT as one that carries none', c.lines.some((l) => l.startsWith('EMBED-STATE-CONFLICT') && l.includes(' DS-PANEL a,b ')), JSON.stringify(c.lines));
      await exec(r, 'refresh');
      eq('UI-WEB-438 and refresh leaves the instance untouched', withValue, read(r, PAGE));
    }
  }

  // The owned attribute and the text-valued attribute at a mark inside a closed fill (UI-WEB-430, UI-WEB-432).
  {
    const tip = (v) => (v === null ? '<a data-ds="DS-TIP@1" class="tip" data-ds-state="default">Tip</a>' : `<a data-ds="DS-TIP@1" class="tip" data-x="${v}" data-ds-state="default" data-ds-attr="data-x">Tip</a>`);
    const link = (v) => `<a data-ds="DS-LINK@1" class="link" href="#" title="${v}" data-ds-state="default" data-ds-text="title@title">Link</a>`;
    const sample = panel(`  ${closedBox('Box', `${tip('d')}${link('Panel')}`)}`);
    const onPage = (inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n${inner}\n</section>\n</main>\n`;
    const root = project({ default: sample }, { [PAGE]: onPage('X') }, ['tip', 'link']);
    await exec(root, 'refresh');
    const expansion = read(root, PAGE);
    eq('UI-WEB-430 UI-WEB-432 the expansion carries the owned attribute and the text-valued attribute of the nested instances as the sample holds them', onPage(`  ${closedBox('Box', `${tip('d')}${link('Panel')}`)}`), expansion);
    eq('UI-WEB-430 the sample is a usable source and check is clean', `0 ${OK(6)}`, sum(await exec(root, 'check')));
    const own = expansion.replace('data-x="d"', 'data-x="mine"').replace('title="Panel"', 'title="Mine"');
    put(root, PAGE, own);
    eq('UI-WEB-432 UI-WEB-251 the owned attribute and the text-valued attribute of the instance at the marks are no drift, and refresh keeps both', `0 ${OK(6)}|${NO_DRIFT(6)}`, `${sum(await exec(root, 'check'))}|${sum(await exec(root, 'refresh'))}`);
    eq('UI-WEB-432 the screen is the same bytes', own, read(root, PAGE));
    // The absence of an owned attribute at a paired node is the instance's own.
    const absent = onPage(`  ${closedBox('Box', `${tip(null)}${link('Panel')}`)}`);
    put(root, PAGE, absent);
    eq('UI-WEB-432 UI-WEB-252 a node paired with no owned attribute is the instance\'s own absence: check is clean and refresh changes nothing', `0 ${OK(6)}|${NO_DRIFT(6)}`, `${sum(await exec(root, 'check'))}|${sum(await exec(root, 'refresh'))}`);
    check('UI-WEB-432 and the attribute stays absent', !read(root, PAGE).includes('data-x'));
    // A fill that holds none of the nodes pairs nothing: every mark gets the default of the sample, owned attribute and text-valued attribute included.
    put(root, PAGE, onPage(`  ${closedBox('Box', '')}`));
    await exec(root, 'refresh');
    eq('UI-WEB-436 a fill with none of the nodes is written from the sample, the defaults at every mark', expansion, read(root, PAGE));
    eq('UI-WEB-436 UI-WEB-155 and the second refresh changes nothing', `0 ${OK(6)}|0 ui-web-embed: OK (0 refreshed, 6 unchanged)`, `${sum(await exec(root, 'check'))}|${sum(await exec(root, 'refresh'))}`);
  }

  // UI-WEB-430, UI-WEB-334: an unmarked copy inside a closed fill that holds a mark is plain markup there, as one outside every fill is; in an open fill
  // it is a copy to judge, as ever.
  {
    const copy = '<div data-ds="DS-BOX@1" class="box"><span class="box__label" data-ds-text="label">One</span></div>';
    // The outer box writes no record of its label, so the name is recorded by the copy alone and no count of a name could tell it a mark.
    const bare = (body) => closedBox('Box', body).replace(' data-ds-text="label"', '');
    const closed = project({ default: panel(`  ${bare(copy)}`) });
    const c = await exec(closed, 'refresh');
    eq('UI-WEB-430 UI-WEB-334 an unmarked copy in a closed fill that holds a mark of the panel is plain markup: no EMBED-NO-STATE, the sample is left as it is', `0 ui-web-embed: OK (0 refreshed, 1 unchanged)|${panel(`  ${bare(copy)}`)}`, `${sum(c)}|${read(closed, SAMPLE('panel'))}`);
    const open = await exec(project({ default: panel(`  ${box('Box', copy)}`) }), 'refresh');
    check('UI-WEB-405 UI-WEB-334 the same copy in the fill of an open slot is a copy to judge: EMBED-NO-STATE', open.lines.includes(`EMBED-NO-STATE ${SAMPLE('panel')}:2 DS-BOX`), JSON.stringify(open.lines));
  }

  // UI-WEB-437, UI-WEB-435, UI-WEB-427, UI-WEB-334: a slot closed implicitly behaves as one that carries the attribute at every place that tells open from
  // closed: a closed slot written inside it is valid, and an unmarked copy that holds a mark in it is plain markup.
  {
    const nestedClosed = (label) => closedBox('Box', box('One', closedBox('In', box(label, 'd'))));
    const one = panel(`  ${nestedClosed('Deep')}`);
    const r = project({ default: one });
    const c = await exec(r, 'check');
    eq('UI-WEB-437 UI-WEB-435 UI-WEB-427 a closed slot written inside an implicitly closed slot is valid: no EMBED-CLOSED-SLOT, the sample is clean', `0 ${OK(4)}`, sum(c));
    const two = { default: one, loading: panel(`  ${closedBox('Box', `${box('One', closedBox('In', box('Deep', 'd')))}<i>x</i>`)}`) };
    eq('UI-WEB-437 UI-WEB-435 the same with two states, which differ by a node outside the marks', `0 ${OK(8)}`, sum(await exec(project(two), 'check')));
    const onPage = (inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">\n${inner}\n</section>\n</main>\n`;
    const screen = project({ default: one }, { [PAGE]: onPage('X') });
    await exec(screen, 'refresh');
    eq('UI-WEB-437 UI-WEB-427 the screen holds the expansion with that attribute in it and is no refusal', `0 ${OK(8)}`, sum(await exec(screen, 'check')));
    // The attribute written inside an open slot (no closed slot above it) stays refused.
    const open = project({ default: panel(`  ${box('Box', box('One', closedBox('In', box('Deep', 'd'))))}`) });
    check('UI-WEB-427 the same shape under a slot that no closed slot holds is refused as outside a passed-through place', (await exec(open, 'check')).lines.some((l) => l.startsWith('EMBED-CLOSED-SLOT') && l.endsWith(OUTSIDE)));
    // An unmarked copy that holds a mark, inside the content of an implicitly closed slot, is plain markup there as in a closed fill.
    const copy = '<div data-ds="DS-BOX@1" class="box"><span class="box__label" data-ds-text="label">One</span></div>';
    const bareOne = `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label">Box</span><div class="box__body" data-ds-slot="body">${copy}</div></div>`;
    const bareOuter = closedBox('Box', bareOne).replace(' data-ds-text="label"', '');
    const holds = project({ default: panel(`  ${bareOuter}`) });
    const h = await exec(holds, 'refresh');
    eq('UI-WEB-437 UI-WEB-334 an unmarked copy that holds a mark inside an implicitly closed slot is plain markup: no EMBED-NO-STATE, the sample stays', `0 ui-web-embed: OK (0 refreshed, 2 unchanged)|${panel(`  ${bareOuter}`)}`, `${sum(h)}|${read(holds, SAMPLE('panel'))}`);
  }

  // UI-WEB-434: `convert` treats the marks inside a closed fill as places of the element when it compares a copy with a state.
  {
    const fill2 = `${box('One', 'a')}${box('Two', 'b')}`;
    const sample = panel(`  ${closedBox('Box', fill2)}`);
    // The copy of the panel holds the instances the screen wrote: the outer box with its own heading and the two boxes in its closed fill.
    const copyOfPanel = (inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel">\n  ${closedBox('Heading', inner)}\n</section>\n</main>\n`;
    const fill = `${box('Screen heading', 'first note')}${box('Screen text', 'second note')}`;
    const root = project({ default: sample }, { [PAGE]: copyOfPanel(fill) });
    const out = await exec(root, 'convert');
    check('UI-WEB-434 UI-WEB-194 a copy that differs from the state only at the marks inside the closed fill is converted to the instance of the panel', out.code === 0 && out.lines.some((l) => l.startsWith('CONVERT-COPY') && l.endsWith('DS-PANEL default')), JSON.stringify(out.lines));
    eq('UI-WEB-434 UI-WEB-197 the records that the nested instances carry at the marks are the records of the new instance, and convert marks nothing in the sample', `0 ${SUMMARY(0, 1, 0, 0)}`, `${out.code} ${out.lines.filter((l) => l.startsWith('ui-web-embed: convert')).join('|')}`);
    const converted = read(root, PAGE);
    check('UI-WEB-434 the values of the copy stand at their marks', ['Heading', 'Screen heading', 'Screen text', 'first note', 'second note'].every((t) => converted.includes(`>${t}<`)) && converted.includes('<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default">'), converted);
    eq('UI-WEB-434 UI-WEB-365 the tree is check-clean after convert, and refresh writes nothing', `0 ${OK(6)}|0 ui-web-embed: OK (0 refreshed, 6 unchanged)`, `${sum(await exec(root, 'check'))}|${sum(await exec(root, 'refresh'))}`);
    eq('UI-WEB-434 UI-WEB-193 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(root, 'convert')));
    // Any other difference inside the closed fill keeps the copy from matching: a node or a text outside the marks.
    for (const [what, extra] of [['a node', '<i>x</i>'], ['a text', 'note']]) {
      const other = project({ default: sample }, { [PAGE]: copyOfPanel(`${fill}${extra}`) });
      const o = await exec(other, 'convert');
      // The difference lies at no mark, so the copy matches nothing as it stands: the walk finds a place that can be marked, the children of the root
      // (UI-WEB-200), and the inference of that mark is what follows, where a difference at a mark infers nothing (above).
      check(`UI-WEB-439 UI-WEB-434 UI-WEB-198 UI-WEB-200 ${what} in the closed fill that no mark owns is no difference at a mark: the root gets a slot mark inferred, as for any other difference`, o.lines.some((l) => l.startsWith('CONVERT-MARK') && l.includes(' DS-PANEL default slot ')) && o.lines.some((l) => l.startsWith('ui-web-embed: convert 1 elements marked')), JSON.stringify(o.lines));
    }
    // An element of another tag where the sample has a mark is no mark: the node is told by its place.
    const tagged = project({ default: sample }, { [PAGE]: copyOfPanel(fill.replace('<span class="box__label" data-ds-text="label">Screen heading</span>', '<b class="box__label" data-ds-text="label">Screen heading</b>')) });
    const t = await exec(tagged, 'convert');
    check('UI-WEB-439 UI-WEB-205 UI-WEB-431 a node whose tag differs from that of the mark, where no mark can be inferred, is CONVERT-UNMATCHED', t.lines.some((l) => l.startsWith('CONVERT-UNMATCHED') && l.includes(' DS-PANEL ')), JSON.stringify(t.lines));
  }

  // ---- UI-DSG-80, UI-DSG-81, UI-DSG-83, UI-DSG-84, UI-DSG-85, UI-DSG-89, UI-WEB-176: the text the layer gives the Designer ------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const section = style.slice(style.indexOf('<!-- id: embedded -->'));
    check('UI-DSG-83 the text tells to write data-ds-closed-slot="<name>" on the slot element of a nested instance, with one name equal to the data-ds-slot name of that element, when the element renders the slot itself', /write `data-ds-closed-slot="<name>"` on the slot element of the nested instance/.test(section) && /one slot name equal to the `data-ds-slot` name of that same element/.test(section) && /When the element renders that slot itself, in every instance/.test(section));
    check('UI-DSG-83 it says when: the content differs between the states, or no instance is meant to change it', /the content differs between the states of the element, or no instance is meant to change it/.test(section));
    check('UI-DSG-83 it says that the fill is the own markup of the element: written by the expansion, kept by refresh, compared by check, no fill listed by an instance', /the expansion writes it as the sample holds it, `refresh` keeps it, `check` compares it, and an instance of the element lists no fill for the name/.test(section));
    check('UI-DSG-83 it says that without the attribute the slot passes through as before and that no command writes the attribute', /Without the attribute the slot passes through as before; no command writes the attribute into a sample for you/.test(section));
    check('UI-DSG-84 the text says what EMBED-CLOSED-SLOT is printed for and how each refusal is cleared', section.includes('`EMBED-CLOSED-SLOT <file>:<line> <name> <reason>` is printed for a value that is not equal to the `data-ds-slot` name of its own element') && /another name, several names, an empty value/.test(section) && /it belongs on the slot element of a nested instance in the sample of the element that fills the slot itself, and elsewhere \(a screen, a layout, a fill\) it stands only where the expansion of an instance writes it from that instance\'s own sample/.test(section) && /Clear it by correcting the name or removing the attribute/.test(section));
    check('UI-DSG-84 it says that the line fails check and refresh, that refresh never edits a sample for it, and that convert leaves an existing attribute as written', /fails `check` and `refresh`, and `refresh` never edits a sample for it/.test(section) && /`convert` leaves an existing one as written/.test(section));
    check('UI-DSG-90 the text says that the attribute is an attribute of a state sample like any other in a combination, kept where the states agree, and that a combination never closes or reopens a slot while another of its states changes what it holds', /an attribute of a state sample like any other/.test(section) && /kept when the base state and the named states agree on it/.test(section) && /never closes or reopens a slot while another of its states changes what that slot holds/.test(section));
    check('UI-DSG-90 it says that such a pair, and two states that write the attribute differently, give EMBED-STATE-CONFLICT that an instance never clears, and that convert reports a set of them as states conflict', /give `EMBED-STATE-CONFLICT`, which an instance can never clear because it cannot fill a closed slot/.test(section) && /`CONVERT-UNMATCHED` with `states conflict at <place>`/.test(section));
    check('UI-DSG-90 it says that the conflict is cleared by making the states agree on the attribute or by moving the change of the fill into the state that also closes or reopens the slot', /making the states agree on the attribute or by moving the change of the fill into the state that also closes or reopens the slot/.test(section));
    check('UI-DSG-85 UI-WEB-433 the text says that two states that differ inside the fill of a closed slot at a place outside the marks are distinct, and that the attribute clears EMBED-STATE-INDISTINCT for such a pair', /Two states that differ inside the fill of a closed slot by an extra nested instance, a node or a text outside those marks are distinct, so the attribute clears `EMBED-STATE-INDISTINCT` for such a pair/.test(section));
    check('UI-DSG-85 UI-DSG-93 it says that two states that differ only at a mark inside the fill stay EMBED-STATE-INDISTINCT, cleared by a change at a place no instance owns', /two states that differ only by the text, the slot content or the owned attribute value at a mark inside the fill are `EMBED-STATE-INDISTINCT` as before \(the root tag of a nested instance there is no such mark for this rule: it is kept in the comparison, so a difference only in it keeps the states distinct\), and are cleared by a change at a place no instance owns/.test(section));
    check('UI-DSG-83 UI-DSG-91 the text says that the attribute takes only the slot as a whole out of the places of the element and that the marks of the nested instances inside the fill, and the root tag of one that lists ownedTags, stay marks of it, at any depth', /The attribute takes only the slot as a whole out of the places of the element: the `data-ds-text`, `data-ds-slot` and `data-ds-attr` marks of the nested instances inside the fill stay marks of the element, and so does the root tag of a nested instance whose element lists `ownedTags` \(see "Root tags an instance owns"\), at any depth and inside a closed slot nested in the fill/.test(section));
    check('UI-DSG-91 it says that such a mark is told by its node and never by its name, so two of one name collide with nothing, and that no name is to be relied on as unique inside a closed fill', /Each is told by its node in the fill \(a step at a nested instance whose element lists `ownedTags` is the element ID, so another listed tag is the same node\) and never by its name, so a heading and a text that both record `text-1` in a closed fill are two marks that collide with nothing, and a mark of that name elsewhere in the element stays a separate mark; never rely on a name being unique inside a closed fill/.test(section));
    check('UI-DSG-131 UI-DSG-93 UI-WEB-437 the text says that inside a closed fill a slot whose content in the sample holds any element and whose element carries no data-ds-open-slot is closed implicitly, with no attribute, and that the marks inside it are marks of the element', /Inside a closed fill the slot of a nested instance passes through only when its content in the sample is text only, with no child element at all \(tagged `data-ds` or not\), or when its element carries `data-ds-open-slot` \(see "A slot of a nested instance that the element opens: `data-ds-open-slot`"\); a slot whose content holds any element and whose element carries no `data-ds-open-slot` is closed implicitly, as if it carried the attribute \(you write none\): you open a slot of that kind by the attribute alone, never by what the slot holds, and a slot that holds elements and carries no attribute stays closed; its content is the element's own markup, an instance that fills its name is `EMBED-NO-SLOT`, and the marks inside it are marks of the element by the same rules, to any depth, judged on each state sample/.test(section));
    check('UI-DSG-92 UI-WEB-432 the text says that refresh writes the closed fill from the sample and puts the values of the instance back at the marks, paired by node, and that check reports drift only outside them', /`refresh` writes the closed fill from the sample of the element and puts the instance's own texts, slot contents and owned attributes back at those marks, paired by node, and `check` reports drift only outside them/.test(section));
    check('UI-DSG-92 UI-WEB-436 it says that a value that matches no mark is never moved to another one, that the default of the sample is written and the value dropped, and that the instances are reread after a change of the structure', /is not moved to another mark: the sample's default is written there and the value is dropped, so reread the instances after changing the structure of a closed fill and run `refresh`/.test(section));
    check('UI-DSG-93 UI-WEB-434 the text says that convert compares a copy with a state treating the marks inside a closed fill as places of the element, and that any other difference there keeps the copy from matching', /`convert` compares a copy with a state treating the marks inside a closed fill as places of the element, so a copy that differs only at them still matches; /.test(section) && /any other difference inside a closed fill keeps it from matching as it stands: the inference of slot marks applies as for a difference anywhere else in the element, so such a copy is converted through a slot mark inferred at the root of the element in the sample, and is `CONVERT-UNMATCHED` only where no mark can be inferred/.test(section));
    check('UI-DSG-85 it says that this holds only when the element means to render the slot itself, never to silence the finding for a slot that instances fill', /write it only when the element means to render the slot itself, never to silence the finding for a slot that instances are meant to fill/.test(section));
    check('UI-DSG-80 the text says that the content of a slot that an instance can fill is no change of a state, and the fill of a closed slot is one', /A text, the content of a slot that an instance can fill or the value or presence of an owned attribute that differs between two states is no such change/.test(section) && /and so is the fill of a closed slot outside the marks inside it/.test(section));
    check('UI-DSG-81 the text says that changing the default content of a slot that an instance can fill clears nothing', /changing the default text, the default content of a slot that an instance can fill or the value of an owned attribute clears nothing/.test(section));
    check('UI-DSG-89 the text says what EMBED-STATE-INDISTINCT means, that it is printed whether or not an instance names either state, and that it fails check and refresh', section.includes('`EMBED-STATE-INDISTINCT <file>:<line> <ID> <S1> <S2>` means that the two named states differ only at places an instance owns') && /whether or not an instance names either state/.test(section) && /fails `check` and `refresh`/.test(section));
    check('UI-WEB-176 the text of the findings says that EMBED-CLOSED-SLOT names an element of a sample, not an instance', /`EMBED-STATE-INDISTINCT` and `EMBED-CLOSED-SLOT` \(above\) name a pair of states of one sample or an element of a sample, not an instance/.test(section));
  }

  finish('ui-web-embed closed slot (data-ds-closed-slot on a slot of a nested instance: the fill is the own markup of the element, EMBED-STATE-INDISTINCT, refresh and check, the instance carries no fill for it, EMBED-CLOSED-SLOT and its refusals, the sample that is no source, convert keeps it and never writes it, the text the Designer reads)');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
