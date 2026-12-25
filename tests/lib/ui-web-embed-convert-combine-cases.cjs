// tests/lib/ui-web-embed-convert-combine-cases.cjs — the cases of tests/ui-web-embed.test.sh for the conversion of a copy that is an instance
// of a combination of states (facts UI-WEB-230 to UI-WEB-239, UI-DSG-73 to UI-DSG-76; the composition itself is UI-WEB-218 to UI-WEB-229): an
// unmarked copy that equals the composed result of several states of its element becomes an instance that names them, the base state is
// never written, an ambiguity or a conflict is a finding of its own and the copy stays as it is. The command runs in process on a fixture
// project of neutral elements; no Storybook, no browser. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish, readText } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const composer = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed-compose.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state) => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page', 'default');
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const at = (n) => `${PAGE}:${n}`;

// A button: base `btn btn-primary`; `ghost` replaces btn-primary with btn-ghost, `compact` adds btn-compact (the palette order is the order of
// this table, so `compact ghost` is `btn btn-compact btn-ghost`).
const btnSample = (cls) => `<button data-ds="DS-BUTTON@1" class="${cls}" title="tip">Go</button>\n`;
const BTN = { default: btnSample('btn btn-primary'), compact: btnSample('btn btn-primary btn-compact'), ghost: btnSample('btn btn-ghost') };
// A labeled button: the label is a text mark of the sample, so a copy may carry its own text.
const lab = (cls, label = 'Go') => `<button data-ds="DS-LABELED@1" class="${cls}"><span class="lb__t" data-ds-text="label">${label}</span></button>\n`;
const LAB = { default: lab('lb'), s: lab('lb lb-s'), m: lab('lb lb-m') };
// Four states with one root class each, and a state that makes the changes of two others.
const note = (cls) => `<p data-ds="DS-AMB@1" class="${cls}">x</p>\n`;
const AMB = { default: note('n'), b: note('n x-b'), c: note('n x-c'), d: note('n x-b x-c') };
// Two states that set one attribute differently; the root names the attribute as a mark in the second element.
const cfl = (id, cls, title, mark) => `<p data-ds="${id}@1" class="${cls}"${title === null ? '' : ` title="${title}"`}${mark}>x</p>\n`;
const CONF = { default: cfl('DS-CONF', 'cf', null, ''), a: cfl('DS-CONF', 'cf cf-a', '1', ''), b: cfl('DS-CONF', 'cf cf-b', '2', '') };
const CONM = { default: cfl('DS-CONM', 'cm', '0', ' data-ds-text="tip@title"'), a: cfl('DS-CONM', 'cm cm-a', '1', ' data-ds-text="tip@title"'), b: cfl('DS-CONM', 'cm cm-b', '2', ' data-ds-text="tip@title"') };
// No `default`, so no base state: only single states are compared.
const nb = (cls) => `<p data-ds="DS-NOBASE@1" class="${cls}">x</p>\n`;
const NOBASE = { calm: nb('nb'), bold: nb('nb nb-bold'), wide: nb('nb nb-wide') };
// `same` is the sample of the base state again: a state with no own change.
const nop = (cls) => `<p data-ds="DS-NOOP@1" class="${cls}">x</p>\n`;
const NOOP = { default: nop('o'), a: nop('o oa'), same: nop('o'), c: nop('o oc') };
// A state that changes a text and not a class, beside one that adds a class.
const fd = (cls, text) => `<p data-ds="DS-FEED@1" class="${cls}">${text}</p>\n`;
const FEED = { default: fd('f', 'Hello'), a: fd('f fa', 'Hello'), b: fd('f', 'World') };
// A copy that shows the changes of both `a` and `b` and differs at a place no sample marks (the first text) matches no set.
const fd2 = (cls, x, y) => `<p data-ds="DS-FD2@1" class="${cls}"><b>${x}</b><i>${y}</i></p>\n`;
// A state with a class change and one whose only change is another text at a marked place: the second is never a part of a set.
const lb2 = (cls, label) => `<button data-ds="DS-LB2@1" class="${cls}"><span class="lb__t" data-ds-text="label">${label}</span></button>\n`;
const LB2 = { default: lb2('lb', 'Go'), s: lb2('lb lb-s', 'Go'), t: lb2('lb', 'Other') };
// Two states that add a class each, a state that sets an attribute, and one that adds both classes: no state alone equals the copy
// `n x-b x-c` with title="1", while four sets of several states do.
const amb2 = (cls, extra = '') => `<p data-ds="DS-AMB2@1" class="${cls}"${extra}>x</p>\n`;
const AMB2 = { default: amb2('n'), b: amb2('n x-b'), c: amb2('n x-c'), t: amb2('n', ' title="1"'), r: amb2('n x-b x-c') };
const FD2 = { default: fd2('g', 'one', 'two'), a: fd2('g ga', 'one', 'two'), b: fd2('g', 'one', 'TWO') };
// A state whose root is another tag is no candidate.
const TAGY = {
  default: '<div data-ds="DS-TAGY@1" class="t">x</div>\n', a: '<div data-ds="DS-TAGY@1" class="t ta">x</div>\n',
  b: '<div data-ds="DS-TAGY@1" class="t tb">x</div>\n', z: '<span data-ds="DS-TAGY@1" class="t tz">x</span>\n',
};
// Three states of one class each: three candidates, so four sets of several states are compared.
const tri = (cls) => `<p data-ds="DS-TRI@1" class="${cls}">x</p>\n`;
const TRI = { default: tri('tri'), t1: tri('tri tri-1'), t2: tri('tri tri-2'), t3: tri('tri tri-3') };
// Lists of 2100 children that share no tag: the pairing of their children needs more than 4000000 cells.
const big = (tag, cls) => `<div data-ds="DS-BIG@1" class="${cls}">${`<${tag}></${tag}>`.repeat(2100)}</div>\n`;
const BIG = { default: big('i', 'big'), a: big('b', 'big big-a'), b: big('i', 'big big-b') };
// The class of the base has three spaces between its classes and no state changes a class: the composition keeps those bytes, so a copy
// with one space has its class rewritten to the composition's, and the rewritten tag is longer by two.
const ws = (extra) => `<p data-ds="DS-WS@1" class="w   v"${extra}>x</p>\n`;
const WS = { default: ws(''), a: ws(' title="1"'), b: ws(' lang="x"') };
// Three states that share one root class and make their own insertion, and a state that adds one class (a size): the copy of a shared state
// and the size is the composition of those two alone, which the set of all candidates and the sets less one never equal (four candidates).
const sub = (cls, part) => `<p data-ds="DS-SUB@1" class="${cls}">x${part}</p>\n`;
const SUB = { default: sub('sb', ''), s1: sub('sb sb-sh', '<i class="sb__1"></i>'), s2: sub('sb sb-sh', '<i class="sb__2"></i>'), s3: sub('sb sb-sh', '<i class="sb__3"></i>'), size: sub('sb sb-big', '') };
// Two states with the same class and the same insertion, and a size: the copy of either with the size is two sets of two states.
const sub2 = (cls, part) => `<p data-ds="DS-SUB2@1" class="${cls}">x${part}</p>\n`;
const SUB2 = { default: sub2('sc', ''), a: sub2('sc sc-sh', '<i class="sc__1"></i>'), b: sub2('sc sc-sh', '<i class="sc__1"></i>'), size: sub2('sc sc-big', '') };
// Thirteen states of one class each, and twelve: the bound of the search is twelve candidates.
const many = (id, n) => { const o = { default: `<p data-ds="${id}@1" class="mn">x</p>\n` }; for (let i = 1; i <= n; i++) o[`k${String(i).padStart(2, '0')}`] = `<p data-ds="${id}@1" class="mn mn-${i}">x</p>\n`; return o; };
// States that change attributes only, one state making two of the changes: the pruning of the subsets by the changes the copy shows.
const att = (extra) => `<p data-ds="DS-ATT@1" class="at"${extra}>x</p>\n`;
const ATT = { default: att(''), a: att(' title="1"'), b: att(' lang="x"'), c: att(' dir="rtl"'), d: att(' title="1" lang="x"') };
// A state that removes a sibling shifts the position of an insertion of another state in the copy: the copy `<u></u><b></b>` pairs `<b>` with
// the base's second child, so the insertion of `<u>` stands first in the copy and after `<i>` in the sample of `s2`.
const rm = (cls, inner) => `<p data-ds="DS-RM@1" class="${cls}">${inner}</p>\n`;
const RM = { default: rm('cx', '<i></i><b></b>'), s1: rm('cx', '<b></b>'), s2: rm('cx cx-x', '<i></i><u></u><b></b>'), s3: rm('cx cx-x', '<i></i><b></b>') };
// A sample-only mark on the ROOT of the base (UI-WEB-247): three states that share a root class and make an own change of their own
// attribute, and a size. A copy of two of the shared states and the size is a proper subset of the four candidates, which the set of all four
// never equals. No copy carries the mark. `markup` is what the root of every sample carries, `inStates` what only the states add to it.
const mk = (id, cls, own, markup) => `<p data-ds="${id}@1" class="${cls}"${own}${markup}>x</p>\n`;
const mkStates = (id, markup, inStates = '') => ({
  default: mk(id, 'mk', '', markup),
  x1: mk(id, 'mk mk-sh', ' title="1"', markup + inStates),
  x2: mk(id, 'mk mk-sh', ' dir="rtl"', markup + inStates),
  x3: mk(id, 'mk mk-sh', ' aria-label="c"', markup + inStates),
  z: mk(id, 'mk mk-z', '', markup + inStates),
});
const MKA = mkStates('DS-MKA', ' data-ds-attr="role"');
const MKT = mkStates('DS-MKT', ' data-ds-text="label"');
const MKS = mkStates('DS-MKS', ' data-ds-slot="body"');
const MKV = mkStates('DS-MKV', ' data-ds-attr="dir"');
const MKD = mkStates('DS-MKD', '', ' data-ds-attr="role"');
const MKN = mkStates('DS-MKN', '');
const MN13 = many('DS-MN13', 13);
const MN12 = many('DS-MN12', 12);
// Two children of one tag told apart by their class (UI-WEB-355): `x` replaces the first by another tag, `y` changes the second.
const prs = (inner) => `<div data-ds="DS-PAIR@1" class="pr">${inner}</div>\n`;
const PAIR = { default: prs('<div class="a">A</div><div class="b">B</div>'), x: prs('<span class="a">A</span><div class="b">B</div>'), y: prs('<div class="a">A</div><div class="b">B2</div>') };
const ZONE = { default: '<section data-ds="DS-ZONE@1" class="zone"><div class="zone__body" data-ds-slot="body"><p class="zone__empty">Empty</p></div></section>\n' };
const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';

const ELEMENTS = [
  ['btn', 'DS-BUTTON', BTN], ['lab', 'DS-LABELED', LAB], ['amb', 'DS-AMB', AMB], ['conf', 'DS-CONF', CONF], ['conm', 'DS-CONM', CONM],
  ['nobase', 'DS-NOBASE', NOBASE], ['noop', 'DS-NOOP', NOOP], ['feed', 'DS-FEED', FEED], ['fd2', 'DS-FD2', FD2], ['lb2', 'DS-LB2', LB2], ['amb2', 'DS-AMB2', AMB2], ['tagy', 'DS-TAGY', TAGY], ['tri', 'DS-TRI', TRI],
  ['sub', 'DS-SUB', SUB], ['sub2', 'DS-SUB2', SUB2], ['att', 'DS-ATT', ATT], ['rm', 'DS-RM', RM], ['mn13', 'DS-MN13', MN13], ['mn12', 'DS-MN12', MN12], ['pair', 'DS-PAIR', PAIR], ['big', 'DS-BIG', BIG], ['ws', 'DS-WS', WS], ['zone', 'DS-ZONE', ZONE],
  ['mka', 'DS-MKA', MKA], ['mkt', 'DS-MKT', MKT], ['mks', 'DS-MKS', MKS], ['mkv', 'DS-MKV', MKV], ['mkd', 'DS-MKD', MKD], ['mkn', 'DS-MKN', MKN],
];

function passport(id, dir, names) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: names.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}
// A project of the elements above and a page; `only` keeps the elements named, `files` replaces or adds files.
function project(files = {}, only = null) {
  const root = tmp('ui-web-embed-convert-combine');
  for (const [dir, id, states] of ELEMENTS) {
    if (only !== null && !only.includes(id)) continue;
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), Object.keys(states)));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    for (const [name, text] of Object.entries(states)) put(root, SAMPLE(dir, name), text);
  }
  put(root, `${DIR('page')}/design/page.json`, passport('DS-PAGE', DIR('page'), ['default']));
  put(root, `${DIR('page')}/design/page.css`, '.page { }\n');
  put(root, PAGE, PAGE_SAMPLE);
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
const btn = (cls, extra = '') => `<button data-ds="DS-BUTTON@1" class="${cls}" title="tip"${extra}>Go</button>`;
const p = (id, cls, extra = '', inner = 'x') => `<p data-ds="${id}@1" class="${cls}"${extra}>${inner}</p>`;

(async () => {
  // ---- UI-WEB-355: a state that replaces a child by another tag and a state that changes its sibling are one composition ------------------------
  {
    const copy = '<div data-ds="DS-PAIR@1" class="pr"><span class="a">A</span><div class="b">B2</div></div>';
    const root = project({ [PAGE]: page(copy) }, ['DS-PAIR']);
    eq('UI-WEB-355 UI-WEB-231 UI-WEB-232 a copy of the union of x (div.a replaced by a span) and y (div.b changed) is converted to the instance of x,y', `0 CONVERT-COPY ${at(3)} DS-PAIR x,y|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(root)));
    eq('UI-WEB-355 UI-WEB-237 the instance keeps every other byte', page(copy.replace('class="pr"', 'class="pr" data-ds-state="x y"')), read(root, PAGE));
  }

  // ---- UI-WEB-230 UI-WEB-231 UI-WEB-232 UI-WEB-234 UI-WEB-237: the example of the combination ----------------------------------------------------------
  {
    const root = project({ [PAGE]: page(btn('btn btn-compact btn-ghost')) }, ['DS-BUTTON']);
    const r = await conv(root);
    eq('UI-WEB-230 UI-WEB-231 UI-WEB-232 UI-WEB-207 a copy `btn btn-compact btn-ghost` (base `btn btn-primary`, ghost replaces btn-primary, compact adds btn-compact) is the composed result of `compact ghost`: it becomes that instance, the line naming both states', `0 CONVERT-COPY ${at(3)} DS-BUTTON compact,ghost|${SUMMARY(0, 1, 0, 0)}`, sum(r));
    eq('UI-WEB-237 UI-WEB-204 the instance names the states in the order of the palette, keeps every other byte, and has the root classes it had (already in the order of the composition)', page(btn('btn btn-compact btn-ghost', ' data-ds-state="compact ghost"')), read(root, PAGE));
    const done = read(root, PAGE);
    eq('UI-WEB-237 a second convert changes nothing and prints nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root)));
    eq('UI-WEB-237 and writes no byte', done, read(root, PAGE));
    eq('UI-WEB-237 UI-WEB-204 the copy is the expansion of its instance: the refresh writes nothing', '0 ui-web-embed: OK (0 refreshed, 1 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-237 and the check is clean', '0 ui-web-embed: OK (1 checked, 0 unmarked)', sum(await exec(root, 'check')));

    // the base state is never written, a copy of one state is converted as it was
    const single = project({ [PAGE]: page(btn('btn btn-primary'), btn('btn btn-primary btn-compact'), btn('btn btn-ghost')) }, ['DS-BUTTON']);
    const s = await conv(single);
    eq('UI-WEB-234 a copy that matches one state alone is that state, the base one included: the base state is never a part of a set', `0 CONVERT-COPY ${at(3)} DS-BUTTON default|CONVERT-COPY ${at(4)} DS-BUTTON compact|CONVERT-COPY ${at(5)} DS-BUTTON ghost|${SUMMARY(0, 3, 0, 0)}`, sum(s));
    eq('UI-WEB-234 the single states are written with the bytes they had before combinations', page(btn('btn btn-primary', ' data-ds-state="default"'), btn('btn btn-primary btn-compact', ' data-ds-state="compact"'), btn('btn btn-ghost', ' data-ds-state="ghost"')), read(single, PAGE));
    // `default compact` is the expansion of `compact` (UI-WEB-224): a copy of it is a copy of `compact`
    const mixed = project({ [PAGE]: page(btn('btn btn-primary btn-compact')) }, ['DS-BUTTON']);
    await conv(mixed);
    check('UI-WEB-234 the data-ds-state that convert writes never names the base state', !/data-ds-state="[^"]*default/.test(read(mixed, PAGE)), read(mixed, PAGE));
  }

  // ---- UI-WEB-233 UI-WEB-237 UI-WEB-195: the order of the root classes, parent classes, overrides ------------------------------------------------------
  {
    const cp = '<button data-ds="DS-LABELED@1" class="lb lb-m lb-s"><span class="lb__t">Save</span></button>';
    const root = project({ [PAGE]: page(cp) }, ['DS-LABELED']);
    const r = await conv(root);
    eq('UI-WEB-233 a copy whose classes are in another order than the composition is compared as a set: it is converted', `0 CONVERT-COPY ${at(3)} DS-LABELED s,m|${SUMMARY(0, 1, 0, 0)}`, sum(r));
    eq('UI-WEB-233 UI-WEB-237 the instance names `s m` in the order of the palette and has the root classes as the composition has them, the text override recorded', page('<button data-ds="DS-LABELED@1" class="lb lb-s lb-m" data-ds-state="s m"><span class="lb__t" data-ds-text="label">Save</span></button>'), read(root, PAGE));
    eq('UI-WEB-237 the refresh writes nothing after the conversion', '0 ui-web-embed: OK (0 refreshed, 1 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-237 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root)));

    // parent classes, in the order written, interleaved with the classes of the element; a class that is no one's is the root class
    const par = project({ [PAGE]: page(btn('btn page__row btn-ghost btn-compact')) }, ['DS-BUTTON']);
    const pr = await conv(par);
    eq('UI-WEB-233 UI-WEB-195 a class the parent owns and the element does not is a parent class wherever it stands in the class list', `0 CONVERT-COPY ${at(3)} DS-BUTTON compact,ghost|${SUMMARY(0, 1, 0, 0)}`, sum(pr));
    eq('UI-WEB-233 the converted root class is the composition, the parent class after it and in data-ds-class', page(btn('btn btn-compact btn-ghost page__row', ' data-ds-state="compact ghost" data-ds-class="page__row"')), read(par, PAGE));
    eq('UI-WEB-237 and the refresh writes nothing', '0 ui-web-embed: OK (0 refreshed, 1 unchanged)', sum(await exec(par, 'refresh')));
    const bad = project({ [PAGE]: page(btn('btn btn-compact btn-ghost nobody')) }, ['DS-BUTTON']);
    eq('UI-WEB-233 UI-WEB-195 a class that the parent does not own is the root class of the finding (the nearest state ties go by byte order: `compact` before `compact,ghost`), the copy untouched', `1 CONVERT-UNMATCHED ${at(3)} DS-BUTTON no state matches; compact first differs at line 3: root class (expected "btn btn-primary btn-compact", found "btn btn-compact btn-ghost nobody")|${SUMMARY(0, 0, 1, 0)}`, sum(await conv(bad)));
    eq('UI-WEB-233 a set with a class missing is no match either: the copy keeps its bytes', page(btn('btn btn-compact btn-ghost nobody')), read(bad, PAGE));
  }

  // ---- UI-WEB-235 UI-WEB-232: two sets match ---------------------------------------------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page(p('DS-AMB', 'n x-b x-c')) }, ['DS-AMB']);
    const before = read(root, PAGE);
    const r = await conv(root);
    eq('UI-WEB-196 UI-WEB-232 UI-WEB-234 a copy that one state alone gives (`d`, whose changes the states `b` and `c` make together) stays the single state, as without combinations, whatever sets it also equals', `0 CONVERT-COPY ${at(3)} DS-AMB d|${SUMMARY(0, 1, 0, 0)}`, sum(r));
    eq('UI-WEB-234 the written bytes are those of one state', page(p('DS-AMB', 'n x-b x-c', ' data-ds-state="d"')), read(root, PAGE));
    // no single state matches, two sets do: the line names the sets, in byte order, each in palette order (UI-WEB-235)
    const amb2 = project({ [PAGE]: page(p('DS-AMB2', 'n x-b x-c', ' title="1"')) }, ['DS-AMB2']);
    const before2 = read(amb2, PAGE);
    eq('UI-WEB-232 UI-WEB-235 a copy no single state matches that the sets `t,r`, `b,c,t` and `b,c,t,r` all give is the instance of `t,r`: the smallest matching size decides and a larger set never beats it', `0 CONVERT-COPY ${at(3)} DS-AMB2 t,r|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(amb2)));
    eq('UI-WEB-232 the instance names the smallest set only', page(p('DS-AMB2', 'n x-b x-c', ' title="1" data-ds-state="t r"')), read(amb2, PAGE));
    void before;
    void before2;
    // two sets of states, no single one: the line names the sets, a state alone is not among them
    const two = project({ [PAGE]: page(p('DS-AMB', 'n x-b x-c')), [SAMPLE('amb', 'd')]: note('n x-d') }, ['DS-AMB']);
    eq('UI-WEB-235 UI-WEB-232 when the only match is the set of all candidates there is nothing to choose between and the copy is converted', `0 CONVERT-COPY ${at(3)} DS-AMB b,c|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(two)));
    const some = project({ [PAGE]: page(p('DS-AMB', 'n x-b'), p('DS-AMB', 'n x-b x-c x-d')) }, ['DS-AMB']);
    eq('UI-WEB-232 a copy of a single state (`n x-b`) is that state alone: no set of several is a candidate', true, (await conv(some)).lines.includes(`CONVERT-COPY ${at(3)} DS-AMB b`));
    // two single states
    const twin = project({ [PAGE]: page(p('DS-AMB', 'n x-b')), [SAMPLE('amb', 'c')]: note('n x-b') }, ['DS-AMB']);
    eq('UI-WEB-196 UI-WEB-206 two states that give one copy are the single-state ambiguity, whatever the set of both also equals: the line is that of UI-WEB-206', `1 CONVERT-AMBIGUOUS ${at(3)} DS-AMB states b,c|${SUMMARY(0, 0, 0, 1)}`, sum(await conv(twin)));
    const single = project({ [PAGE]: page(p('DS-NOBASE', 'nb nb-bold')), [SAMPLE('nobase', 'wide')]: nb('nb nb-bold') }, ['DS-NOBASE']);
    eq('UI-WEB-235 UI-WEB-206 when every matching set is one state (an element with no base state has no set) the line is that of UI-WEB-206: `states`', `1 CONVERT-AMBIGUOUS ${at(3)} DS-NOBASE states bold,wide|${SUMMARY(0, 0, 0, 1)}`, sum(await conv(single)));
  }

  // ---- UI-WEB-236 UI-WEB-222 UI-WEB-223: a conflict ---------------------------------------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page(p('DS-CONF', 'cf cf-a cf-b')) }, ['DS-CONF']);
    const before = read(root, PAGE);
    const r = await conv(root);
    eq('UI-WEB-236 UI-WEB-222 a copy whose classes fit a combination of states that set one attribute differently is CONVERT-UNMATCHED with the conflict, the place as EMBED-STATE-CONFLICT names it and the two states in palette order, not `root class`', `1 CONVERT-UNMATCHED ${at(3)} DS-CONF states conflict at attribute root title: a,b|${SUMMARY(0, 0, 1, 0)}`, sum(r));
    eq('UI-WEB-236 the copy is left as it is', before, read(root, PAGE));
    eq('UI-WEB-236 UI-WEB-222 a copy with the classes of one state keeps the finding of a copy that fits no state (no conflict is reported where the classes do not fit the combination)', true, (await conv(project({ [PAGE]: page(p('DS-CONF', 'cf cf-a x')) }, ['DS-CONF']))).lines[0].includes('no state matches'));

    // a mark names the place: the copy overrides it, the conflict is cleared and the copy is converted
    const marked = project({ [PAGE]: page(p('DS-CONM', 'cm cm-a cm-b', ' title="9"')) }, ['DS-CONM']);
    const mr = await conv(marked);
    eq('UI-WEB-236 UI-WEB-223 a conflict at a place that a mark of the samples names, which the copy overrides, is no conflict: the copy is converted, the override recorded', `0 CONVERT-COPY ${at(3)} DS-CONM a,b|${SUMMARY(0, 1, 0, 0)}`, sum(mr));
    eq('UI-WEB-223 UI-WEB-237 the instance names the states and the overridden attribute', page(p('DS-CONM', 'cm cm-a cm-b', ' title="9" data-ds-state="a b" data-ds-text="tip@title"')), read(marked, PAGE));
    eq('UI-WEB-237 the refresh writes nothing: the instance has no conflict', '0 ui-web-embed: OK (0 refreshed, 1 unchanged)', sum(await exec(marked, 'refresh')));
    // the copy does not override the place: its instance would be a conflict for `refresh`, so it is no match
    const kept = project({ [PAGE]: page(p('DS-CONM', 'cm cm-a cm-b', ' title="1"')) }, ['DS-CONM']);
    eq('UI-WEB-236 UI-WEB-222 a copy that holds the value of one state at the place of a conflict overrides nothing: no instance of it would expand, so the copy is not converted', true, (await conv(kept)).lines[0].startsWith(`CONVERT-UNMATCHED ${at(3)} DS-CONM`));
  }

  // ---- UI-WEB-234 UI-WEB-231: no base state, a state with no change, a root of another tag --------------------------------------------------------------
  {
    const nobase = project({ [PAGE]: page(p('DS-NOBASE', 'nb nb-bold nb-wide')) }, ['DS-NOBASE']);
    const r = await conv(nobase);
    check('UI-WEB-234 an element with no base state is converted by its single states alone: a combination is `no state matches`, and EMBED-NO-BASE is never printed', r.code === 1 && r.lines[0].startsWith(`CONVERT-UNMATCHED ${at(3)} DS-NOBASE no state matches; `) && !r.lines.join('|').includes('EMBED-NO-BASE'), sum(r));
    eq('UI-WEB-234 the copy is left as it is', page(p('DS-NOBASE', 'nb nb-bold nb-wide')), read(nobase, PAGE));

    const noop = project({ [PAGE]: page(p('DS-NOOP', 'o oa oc')) }, ['DS-NOOP']);
    eq('UI-WEB-234 UI-WEB-231 a state with no own change is never in a set: `a c`, not `a same c`', `0 CONVERT-COPY ${at(3)} DS-NOOP a,c|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(noop)));
    eq('UI-WEB-234 the written names are those of the set', page(p('DS-NOOP', 'o oa oc', ' data-ds-state="a c"')), read(noop, PAGE));

    const tagy = project({ [PAGE]: page(p('DS-TAGY', 't ta tb').replace(/^<p /, '<div ').replace(/<\/p>$/, '</div>')) }, ['DS-TAGY']);
    eq('UI-WEB-231 UI-WEB-239 a state whose root is another tag than the base root is no candidate and no set: the other two are combined', `0 CONVERT-COPY ${at(3)} DS-TAGY a,b|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(tagy)));
  }

  // ---- UI-WEB-231 UI-WEB-239: a state with no class change is a candidate by the place of its change; a combination copy feeds no mark --------------------
  {
    const root = project({ [PAGE]: page(p('DS-FEED', 'f fa', '', 'World')) }, ['DS-FEED']);
    const r = await conv(root);
    eq('UI-WEB-239 UI-WEB-198 UI-WEB-196 a copy that the inference of marks turns into a single state is converted so, as without combinations, though the set `a b` would equal it: the mark is inferred before any set is compared', `0 CONVERT-COPY ${at(3)} DS-FEED a|CONVERT-MARK ${SAMPLE('feed', 'a')}:1 DS-FEED a text text-1|${SUMMARY(1, 1, 0, 0)}`, sum(r));
    eq('UI-WEB-239 UI-WEB-198 the mark is in the sample of the state and the instance is that of one state', `${fd('f fa', 'Hello').replace('>Hello', ' data-ds-text="text-1">Hello')}|${page(p('DS-FEED', 'f fa', ' data-ds-state="a" data-ds-text="text-1"', 'World'))}`, `${read(root, SAMPLE('feed', 'a'))}|${read(root, PAGE)}`);
    const none = project({ [PAGE]: page(p('DS-FEED', 'f fa', '', 'Other')) }, ['DS-FEED']);
    const nr = await conv(none);
    eq('UI-WEB-231 UI-WEB-239 a text that is not the text of the state is not shown, so the copy matches no set: it feeds the mark of the state it is aligned with, as for any copy of one state', `0 CONVERT-COPY ${at(3)} DS-FEED a|CONVERT-MARK ${SAMPLE('feed', 'a')}:1 DS-FEED a text text-1|${SUMMARY(1, 1, 0, 0)}`, sum(nr));
  }

  // ---- UI-WEB-239 corrected: only a copy that matches a set is barred from inference ---------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page('<p data-ds="DS-FD2@1" class="g ga"><b>ONE</b><i>TWO</i></p>') }, ['DS-FD2']);
    const r = await conv(root);
    check('UI-WEB-239 a copy that shows the changes of two states but matches no set (its first text is unmarked) still feeds the single state it is aligned with: the text marks are written in the sample of `a`', r.lines.includes(`CONVERT-MARK ${SAMPLE('fd2', 'a')}:1 DS-FD2 a text text-1`) && r.lines.includes(`CONVERT-MARK ${SAMPLE('fd2', 'a')}:1 DS-FD2 a text text-2`), sum(r));
    check('UI-WEB-196 UI-WEB-239 the copy then matches the single state `a` with both overrides and is converted to it, as without combinations, though the set `a b` equals it as well', r.lines.includes(`CONVERT-COPY ${at(3)} DS-FD2 a`), sum(r));
    check('UI-WEB-239 the marks are in the file: the copy was not barred', read(root, SAMPLE('fd2', 'a')).includes('data-ds-text="text-1"'));
  }

  // ---- UI-WEB-239: the nearest state may be a set ---------------------------------------------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page(btn('btn btn-compact btn-ghost', ' data-extra="1"')) }, ['DS-BUTTON']);
    eq('UI-WEB-239 UI-WEB-196 the set of all candidates is the nearest state when its first difference comes last: its name is the names joined by a comma', `1 CONVERT-UNMATCHED ${at(3)} DS-BUTTON no state matches; compact,ghost first differs at line 3: attribute data-extra|${SUMMARY(0, 0, 1, 0)}`, sum(await conv(root)));
    const one = project({ [PAGE]: page(btn('btn btn-primary btn-compact x', ' data-extra="1"')) }, ['DS-BUTTON']);
    check('UI-WEB-239 with one candidate there is no set: the nearest state is a single state as before', /no state matches; (default|compact|ghost) first/.test((await conv(one)).lines[0]));
  }

  // ---- UI-WEB-244 UI-WEB-245 UI-WEB-246 UI-WEB-205: states with no class change, the line of a difference in a start tag that is compared rewritten --------
  {
    // two states that change attributes only are candidates when the copy sets the same values at the same places
    const ok = project({ [PAGE]: page('<p data-ds="DS-WS@1" class="w v" title="1" lang="x">x</p>') }, ['DS-WS']);
    eq('UI-WEB-244 UI-WEB-231 two states that set an attribute each and change no class are candidates when the copy sets those values: the set `a b` matches', `0 CONVERT-COPY ${at(3)} DS-WS a,b|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(ok)));
    // a copy that is exactly what `refresh` writes (the class of the composition with its spacing) is accepted and keeps its class bytes
    const exact = project({ [PAGE]: page('<p data-ds="DS-WS@1" class="w   v" title="1" lang="x">x</p>') }, ['DS-WS']);
    eq('UI-WEB-233 UI-WEB-237 a copy whose class is the composition\'s with its spacing is converted too, as the copy with one space is', `0 CONVERT-COPY ${at(3)} DS-WS a,b|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(exact)));
    eq('UI-WEB-233 a class that already has the value keeps its bytes', page('<p data-ds="DS-WS@1" class="w   v" title="1" lang="x" data-ds-state="a b">x</p>'), read(exact, PAGE));
    eq('UI-WEB-237 the refresh writes nothing and a second convert changes nothing', '0 ui-web-embed: OK (0 refreshed, 1 unchanged)|0 ' + SUMMARY(0, 0, 0, 0), `${sum(await exec(exact, 'refresh'))}|${sum(await conv(exact))}`);
    // a state whose only change is at a marked place is no candidate, so it never makes a copy ambiguous (UI-WEB-231, UI-WEB-234, UI-WEB-244)
    for (const label of ['Save', 'Go', 'Other']) {
      const lbRoot = project({ [PAGE]: page(`<button data-ds="DS-LB2@1" class="lb lb-s"><span class="lb__t">${label}</span></button>`) }, ['DS-LB2']);
      const lr = await conv(lbRoot);
      eq(`UI-WEB-231 UI-WEB-234 UI-WEB-244 a copy \`lb lb-s\` with the text "${label}" is the single state \`s\`, as without combinations: the state \`t\`, which changes only a marked text, is no candidate`, `0 CONVERT-COPY ${at(3)} DS-LB2 s|${SUMMARY(0, 1, 0, 0)}`, sum(lr));
    }
    const wrong = project({ [PAGE]: page('<p data-ds="DS-WS@1" class="w v" title="2" lang="x">x</p>') }, ['DS-WS']);
    check('UI-WEB-244 an attribute set to another value than the state sets does not hold: the state is no candidate and no set is built', !(await conv(wrong)).lines.join('|').includes('a,b'));
    // a text and a removed node as changes of a state without a class change
    const LST = (items) => `<ul data-ds="DS-LST@1" class="ls">${items.map((i) => `<li>${i}</li>`).join('')}</ul>\n`;
    const lst = { default: LST(['a', 'b', 'c']), t: LST(['A', 'b', 'c']), r: LST(['a', 'b']) };
    const lroot = project({ [SAMPLE('lst', 'default')]: lst.default, [SAMPLE('lst', 't')]: lst.t, [SAMPLE('lst', 'r')]: lst.r, [`${DIR('lst')}/design/lst.json`]: passport('DS-LST', DIR('lst'), ['default', 't', 'r']), [`${DIR('lst')}/design/lst.css`]: '.lst { }\n', [PAGE]: page('<ul data-ds="DS-LST@1" class="ls"><li>A</li><li>b</li></ul>') }, ['DS-WS']);
    eq('UI-WEB-244 a changed text and a removed node hold when the copy has that text at the place and lacks the node: `t r`', `0 CONVERT-COPY ${at(3)} DS-LST t,r|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(lroot)));
    const lpart = project({ [SAMPLE('lst', 'default')]: lst.default, [SAMPLE('lst', 't')]: lst.t, [SAMPLE('lst', 'r')]: lst.r, [`${DIR('lst')}/design/lst.json`]: passport('DS-LST', DIR('lst'), ['default', 't', 'r']), [`${DIR('lst')}/design/lst.css`]: '.lst { }\n', [PAGE]: page('<ul data-ds="DS-LST@1" class="ls"><li>a</li><li>b</li></ul>') }, ['DS-WS']);
    eq('UI-WEB-244 UI-WEB-231 a copy that lacks the node but keeps the text shows the changes of one state only: it is that state alone', `0 CONVERT-COPY ${at(3)} DS-LST r|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(lpart)));

    // UI-WEB-246: a class that only the composition has is the element's own; the parent class stands between the element's classes
    const mid = project({ [PAGE]: page(btn('btn page__row btn-ghost btn-compact')) }, ['DS-BUTTON']);
    eq('UI-WEB-246 `btn-ghost` and `btn-compact` are classes of the composition and the parent class `page__row` stands between them', `0 CONVERT-COPY ${at(3)} DS-BUTTON compact,ghost|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(mid)));
    eq('UI-WEB-246 the converted class has the classes of the composition first and then the parent class', page(btn('btn btn-compact btn-ghost page__row', ' data-ds-state="compact ghost" data-ds-class="page__row"')), read(mid, PAGE));

    // UI-WEB-245: the copy that overrides the place is converted and recomposed with that override; one that holds a state's value is no match
    const cm = project({ [PAGE]: page(p('DS-CONM', 'cm cm-a cm-b', ' title="9"')) }, ['DS-CONM']);
    const calls = [];
    const original = composer.compose;
    composer.compose = (b, n, cover) => { calls.push(JSON.stringify(cover)); return original(b, n, cover); };
    try { await conv(cm); } finally { composer.compose = original; }
    check('UI-WEB-245 the set is composed with every mark overridable first (the conflict at the marked title is cleared), and that composition is the one the own override of the copy (`tip@title`) asks for', calls.length === 2 && calls[0] === '{"entries":[],"slots":[]}' && calls[1] === '{"entries":["tip@title"],"slots":[]}', calls.join(' '));

    // the line of a difference in a start tag whose class value is rewritten to the composition's (three spaces for one): the rewrite
    // makes the compared tag longer by two, and the offset of the difference is that of the copy as written
    const tag = '<p data-ds="DS-WS@1" class="w v" title="1" lang="x"\n     x\n     >x</p>';
    const ml = project({ [PAGE]: `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  ${tag}\n</main>\n` }, ['DS-WS']);
    eq('UI-WEB-205 UI-WEB-239 the first difference of the set that comes last is named at the line the attribute stands on, in the copy as written', `1 CONVERT-UNMATCHED ${at(3)} DS-WS no state matches; a,b first differs at line 4: attribute x|${SUMMARY(0, 0, 1, 0)}`, sum(await conv(ml)));
  }

  // ---- UI-WEB-238 UI-WEB-212: copies in the fills of an instance, the pairing bound --------------------------------------------------------------------------
  {
    const inst = (inner) => `<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div class="zone__body" data-ds-slot="body">${inner}</div></section>`;
    const root = project({ [PAGE]: page(inst(btn('btn btn-ghost btn-compact'))) });
    const r = await conv(root);
    eq('UI-WEB-238 UI-WEB-212 an unmarked copy in a filled slot is judged for combinations as any copy, its parent being the element of the instance', true, r.lines.includes(`CONVERT-COPY ${at(3)} DS-BUTTON compact,ghost`));
    eq('UI-WEB-238 the instance itself is as it was and the copy in its fill is the instance of the set, the classes in the order of the composition', page(inst(btn('btn btn-compact btn-ghost', ' data-ds-state="compact ghost"'))), read(root, PAGE));
    eq('UI-WEB-238 a second convert changes nothing', true, (await conv(root)).lines.length === 1);

    const huge = project({ [PAGE]: page(`<div data-ds="DS-BIG@1" class="big big-a big-b">${'<b></b>'.repeat(2100)}</div>`) }, ['DS-BIG']);
    const hr = await conv(huge);
    eq('UI-WEB-238 a pairing of children past 4000000 cells is CONVERT-UNMATCHED `too large`, the copy untouched, and the run does not fail', `1 CONVERT-UNMATCHED ${at(3)} DS-BIG too large|${SUMMARY(0, 0, 1, 0)}`, sum(hr));
    // exactly the bound: 2000 children against 2000 of another tag is 4000000 cells and is allowed
    const edge = (n) => ({ [SAMPLE('big', 'default')]: `<div data-ds="DS-BIG@1" class="big">${'<i></i>'.repeat(n)}</div>\n`, [SAMPLE('big', 'a')]: `<div data-ds="DS-BIG@1" class="big big-a">${'<b></b>'.repeat(n)}</div>\n` });
    const atBound = project({ ...edge(2000), [PAGE]: page(`<div data-ds="DS-BIG@1" class="big big-a big-b">${'<b></b>'.repeat(2000)}</div>`) }, ['DS-BIG']);
    check('UI-WEB-238 exactly 4000000 cells is allowed: the copy is compared, and is no match of its own (its `b` state is the one that differs)', !(await conv(atBound)).lines.join('|').includes('too large'));
  }

  // ---- UI-WEB-238 UI-WEB-204: an enclosing copy that matches only after the sample it is compared with was converted, in a later file --------------------
  {
    // The sample of the enclosing element lies in a file that comes after the page, and holds the button copy as the designer wrote it
    // (`btn-ghost btn-compact`). In the first round the page is judged first: its button becomes the set instance, but the card
    // is compared with a sample whose own button copy is still unmarked, so it does not match. Only when the sample file has been
    // converted in its turn, in a later round, does the card match: the rounds do not stop after a pass that compared with sets.
    const inner = '<button data-ds="DS-BUTTON@1" class="btn btn-ghost btn-compact" title="tip">Go</button>';
    const card = (x) => `<section data-ds="DS-ZCARD@1" class="zc">${x}</section>`;
    const dir = DIR('zcard');
    const root = project({
      [`${dir}/design/zcard.json`]: passport('DS-ZCARD', dir, ['default']),
      [`${dir}/design/zcard.css`]: '.zc { }\n',
      [`${dir}/design/samples/default.html`]: `${card(inner)}\n`,
      [PAGE]: page(card(inner)),
    }, ['DS-BUTTON']);
    const r = await conv(root);
    eq('UI-WEB-238 UI-WEB-204 the button of the page and of the sample become the set instance, and the card of the page is the instance of its state although it matched only after the sample was converted', `0 CONVERT-COPY ${at(3)} DS-BUTTON compact,ghost|CONVERT-COPY ${at(3)} DS-ZCARD default|CONVERT-COPY ${dir}/design/samples/default.html:1 DS-BUTTON compact,ghost|${SUMMARY(0, 3, 0, 0)}`, sum(r));
    check('UI-WEB-238 UI-WEB-204 the card of the page is the instance of its state and its button the instance of the set', read(root, PAGE).includes('class="zc" data-ds-state="default"') && read(root, PAGE).includes('data-ds-state="compact ghost"'), read(root, PAGE));
    eq('UI-WEB-238 UI-WEB-204 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root)));
  }

  // ---- UI-WEB-232 UI-WEB-235 UI-WEB-236 UI-WEB-239: the search of the subsets of the candidates, the bound of twelve --------------------------------------
  {
    const shared = (...names) => `<p data-ds="DS-SUB@1" class="sb sb-sh${names.includes('size') ? ' sb-big' : ''}">x${names.filter((n) => n !== 'size').map((n) => `<i class="sb__${n.slice(1)}"></i>`).join('')}</p>`;
    const root = project({ [PAGE]: page(shared('s1', 'size')) }, ['DS-SUB']);
    eq('UI-WEB-232 three states that share a root class and make an insertion each, and a size: a copy of the first shared state and the size is the instance of exactly that pair, though the set of all four and the sets of three do not equal it', `0 CONVERT-COPY ${at(3)} DS-SUB s1,size|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(root)));
    eq('UI-WEB-232 the instance names that pair', page(shared('s1', 'size').replace('">x', '" data-ds-state="s1 size">x')), read(root, PAGE));
    const calls = [];
    const orig = composer.compose;
    composer.compose = (...args) => { calls.push(args[1].map((s) => s.name).join(',')); return orig(...args); };
    try { await conv(project({ [PAGE]: page(shared('s1', 'size')) }, ['DS-SUB'])); } finally { composer.compose = orig; }
    eq('UI-WEB-232 the sets are compared by increasing size and the search stops at the first size with a match: only the three sets of two whose classes and changes can equal the copy are composed, and none of three or four', 's1,size s2,size s3,size', calls.join(' '));
    const amb = project({ [PAGE]: page(`<p data-ds="DS-SUB2@1" class="sc sc-sh sc-big">x<i class="sc__1"></i></p>`) }, ['DS-SUB2']);
    const before = read(amb, PAGE);
    eq('UI-WEB-235 UI-WEB-232 two sets of the same smallest size match (`a,size` and `b,size`): an ambiguity naming those two, and not the set of three that also gives the copy', `1 CONVERT-AMBIGUOUS ${at(3)} DS-SUB2 combinations a,size b,size|${SUMMARY(0, 0, 0, 1)}`, sum(await conv(amb)));
    eq('UI-WEB-235 the copy stays as it is', before, read(amb, PAGE));
  }
  {
    // The subsets are not composed when they cannot equal the copy: a class of the copy that no state of the subset adds, or a change of the
    // copy that no state of the subset makes (UI-WEB-232). The pruning never rejects a subset that matches: the one that passes is converted.
    const orig = composer.compose;
    const names = [];
    composer.compose = (...args) => { names.push(args[1].map((s) => s.name).join(',')); return orig(...args); };
    let r;
    const root = project({ [PAGE]: page(p('DS-ATT', 'at', ' dir="rtl" title="1" lang="x"')) }, ['DS-ATT']);
    try { r = await conv(root); } finally { composer.compose = orig; }
    eq('UI-WEB-232 a copy with three attribute changes is the instance of `c,d`, the one set of two whose states make all three', `0 CONVERT-COPY ${at(3)} DS-ATT c,d|${SUMMARY(0, 1, 0, 0)}`, sum(r));
    eq('UI-WEB-232 of the sets of two only `c,d` is composed: the others make not every change of the copy and are rejected before a composition (no set of three, for a set matched)', 'c,d', names.join(' '));
  }
  {
    // The pruning of the subsets never judges a position below the root: the copy is the composition of `s1` (removes `<i>`) and `s2` (adds
    // `cx-x`, inserts `<u>` after `<i>`), the set `s1,s2,s3` also gives its classes but not its text. A key made of the insertion position of the
    // copy (first child) would not be one that `s2` makes (after the first child of the sample) and would reject `s1,s2`.
    const root = project({ [PAGE]: page(p('DS-RM', 'cx cx-x', '', '<u></u><b></b>')) }, ['DS-RM']);
    eq('UI-WEB-232 a subset whose state removes a sibling of the insertion of another state is not rejected by the pruning: the copy is the instance of `s1,s2`, not of the larger `s1,s2,s3`', `0 CONVERT-COPY ${at(3)} DS-RM s1,s2|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(root)));
  }
  {
    const copy = (id, n) => p(id, `mn ${Array.from({ length: n }, (_, i) => `mn-${i + 1}`).join(' ')}`);
    const root = project({ [PAGE]: page(copy('DS-MN13', 13)) }, ['DS-MN13']);
    const orig = composer.compose;
    const sets = [];
    composer.compose = (...args) => { sets.push(args[1].length); return orig(...args); };
    let r;
    try { r = await conv(root); } finally { composer.compose = orig; }
    eq('UI-WEB-232 UI-WEB-205 a copy with 13 candidates is CONVERT-UNMATCHED `too large`, though the set of all of them is its composition', `1 CONVERT-UNMATCHED ${at(3)} DS-MN13 too large|${SUMMARY(0, 0, 1, 0)}`, sum(r));
    eq('UI-WEB-232 UI-WEB-239 no subset is searched: one composition, that of the set of all 13 candidates (the nearest set)', '13', sets.join(' '));
    check('UI-WEB-232 the copy stays as it is', read(root, PAGE) === page(copy('DS-MN13', 13)));
    const at12 = project({ [PAGE]: page(copy('DS-MN12', 12)) }, ['DS-MN12']);
    const r12 = await conv(at12);
    eq('UI-WEB-232 12 candidates are searched: the copy that is the set of all twelve is converted to it', `0 CONVERT-COPY ${at(3)} DS-MN12 ${Object.keys(MN12).filter((n) => n !== 'default').join(',')}|${SUMMARY(0, 1, 0, 0)}`, sum(r12));
  }

  // ---- UI-WEB-232: the number of compositions, cached across the copies -----------------------------------------------------------------------------------
  {
    // A set whose conflict a mark clears costs three compositions: with no place covered, with every marked place covered, and with the
    // places the copy itself overrides (one marked place more than it overrides, so the last two differ). Two copies share the cache.
    const cm2 = (id, cls, title) => `<p data-ds="${id}@1" class="${cls}" title="${title}" data-ds-text="tip@title"><b aria-label="0" data-ds-text="lg@aria-label">x</b></p>\n`;
    const CM2 = { default: cm2('DS-CONM2', 'k', '0'), a: cm2('DS-CONM2', 'k k-a', '1'), b: cm2('DS-CONM2', 'k k-b', '2') };
    const c2 = project({
      ...Object.fromEntries(Object.entries(CM2).map(([n, t]) => [SAMPLE('conm2', n), t])),
      [`${DIR('conm2')}/design/conm2.json`]: passport('DS-CONM2', DIR('conm2'), ['default', 'a', 'b']),
      [`${DIR('conm2')}/design/conm2.css`]: '.conm2 { }\n',
      [PAGE]: page(`<p data-ds="DS-CONM2@1" class="k k-a k-b" title="9"><b aria-label="0">x</b></p>`, `<p data-ds="DS-CONM2@1" class="k k-b k-a" title="8"><b aria-label="0">x</b></p>`),
    }, ['DS-CONM2']);
    const orig = composer.compose;
    const covers = [];
    composer.compose = (...args) => { covers.push(JSON.stringify(args[2])); return orig(...args); };
    let cr;
    try { cr = await conv(c2); } finally { composer.compose = orig; }
    eq('UI-WEB-232 the two copies of the set whose conflict a mark clears are converted', `0 ${SUMMARY(0, 2, 0, 0)}`, `${cr.code} ${cr.lines[cr.lines.length - 1]}`);
    eq('UI-WEB-232 the compositions built for one set whose conflict a mark clears: none covered, every marked place covered, the places the copy overrides; the two copies share them', 3, covers.length, covers.join(' '));
  }
  {
    const copies = [];
    const orders = ['tri tri-3 tri-1 tri-2', 'tri tri-1 tri-2 tri-3', 'tri tri-2 tri-3 tri-1'];
    for (let i = 0; i < 30; i++) copies.push(p('DS-TRI', orders[i % 3]));
    const root = project({ [PAGE]: page(...copies) }, ['DS-TRI']);
    const original = composer.compose;
    let calls = 0;
    composer.compose = (...args) => { calls++; return original(...args); };
    let r;
    try { r = await conv(root); } finally { composer.compose = original; }
    eq('UI-WEB-232 UI-WEB-230 thirty copies of three states in three class orders are converted to `t1 t2 t3`, each by the composition of the set of all candidates', `0 ${SUMMARY(0, 30, 0, 0)}`, `${r.code} ${r.lines[r.lines.length - 1]}`);
    check('UI-WEB-232 every copy of the file is the instance of the one set', read(root, PAGE).split('data-ds-state="t1 t2 t3"').length === 31 && !read(root, PAGE).includes('tri-3 tri-1'));
    eq('UI-WEB-232 the compositions built: the three sets of two lack a class of the copy and are not composed, so the set of all three candidates alone, once for all the copies', 1, calls);
  }

  // ---- UI-WEB-247 UI-WEB-232 UI-WEB-244: a mark that only the sample carries on its root is no change a state must make ----------------------------------------
  {
    // No copy carries a mark (it is the sample's own), so a mark on the root of the base is no difference that a state must produce: the copy of
    // `x1`, `x2` and the size `z` (their classes and their own changes) is the instance of those three, though `x3` is a candidate too.
    const trio = (id, extra = ' title="1" dir="rtl"') => p(id, 'mk mk-sh mk-z', extra);
    const members = [
      ['DS-MKN', 'no mark on the base root (control)'],
      ['DS-MKA', 'data-ds-attr on the base root'],
      ['DS-MKT', 'data-ds-text on the base root'],
      ['DS-MKS', 'data-ds-slot on the base root'],
      ['DS-MKD', 'data-ds-attr that only the states declare'],
    ];
    for (const [id, what] of members) {
      const root = project({ [PAGE]: page(trio(id)) }, [id]);
      eq(`UI-WEB-247 UI-WEB-232 UI-WEB-244 ${what}: the copy of three of four candidate states is the instance of exactly those`, `0 CONVERT-COPY ${at(3)} ${id} x1,x2,z|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(root)));
      eq(`UI-WEB-247 ${what}: the instance keeps every other byte`, page(trio(id).replace('">x', '" data-ds-state="x1 x2 z">x')), read(root, PAGE));
      eq(`UI-WEB-247 UI-WEB-365 ${what}: a second convert changes nothing`, `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root)));
      const chk = await exec(root, 'check');
      check(`UI-WEB-365 ${what}: check accepts the converted instance`, chk.code === 0, chk.lines.join('|'));
    }
    const pair = project({ [PAGE]: page(trio('DS-MKA', ' title="1"')) }, ['DS-MKA']);
    eq('UI-WEB-247 UI-WEB-232 data-ds-attr on the base root: the copy of two of four candidate states is the instance of that pair', `0 CONVERT-COPY ${at(3)} DS-MKA x1,z|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(pair)));
    // A real unmarked change that no state makes is still a difference no set equals: dropping the mark keys must not drop every key.
    for (const id of ['DS-MKA', 'DS-MKT', 'DS-MKS']) {
      const foreign = project({ [PAGE]: page(trio(id, ' title="1" dir="rtl" lang="x"')) }, [id]);
      const before = read(foreign, PAGE);
      const orig = composer.compose;
      const names = [];
      composer.compose = (...args) => { names.push(args[1].map((x) => x.name).join(',')); return orig(...args); };
      let fr;
      try { fr = sum(await conv(foreign)); } finally { composer.compose = orig; }
      check(`UI-WEB-247 UI-WEB-232 ${id}: a copy with a change no state makes (lang) beside a mark on the base root is CONVERT-UNMATCHED and never converted`, fr.startsWith(`1 CONVERT-UNMATCHED ${at(3)} ${id} `) && fr.endsWith(SUMMARY(0, 0, 1, 0)), fr);
      eq(`UI-WEB-247 UI-WEB-232 ${id}: the change no state makes is still a key, so no subset is composed: only the set of all candidates is`, 'x1,x2,x3,z', names.join(' '));
      eq(`UI-WEB-247 ${id}: the unmatched copy stays as it is`, before, read(foreign, PAGE));
    }
    // the value of an attribute that the root declares as owned, and its absence, stay free places (UI-WEB-254)
    const val = project({ [PAGE]: page(trio('DS-MKV', ' title="1" dir="ltr"')) }, ['DS-MKV']);
    eq('UI-WEB-247 UI-WEB-254 a copy that differs from the states at the owned attribute by value is the instance of the states that make its other changes', `0 CONVERT-COPY ${at(3)} DS-MKV x1,z|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(val)));
    const gone = project({ [PAGE]: page(trio('DS-MKV', ' title="1"')) }, ['DS-MKV']);
    eq('UI-WEB-247 UI-WEB-254 a copy that lacks the owned attribute that a state sets is the instance of the states that make its other changes', `0 CONVERT-COPY ${at(3)} DS-MKV x1,z|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(gone)));
  }

  // ---- UI-DSG-73 to UI-DSG-76: the text the layer gives the Designer ---------------------------------------------------------------------------------------
  {
    const style = readText(path.join(fx.repo, 'stack', 'ui-web', 'style.md'));
    const section = style.slice(style.indexOf('<!-- id: embedded -->'), style.indexOf('<!-- id: baselines -->'));
    check('UI-DSG-73 the text says a copy equal to the composed result of several states becomes an instance that names them (`compact ghost`), the base state never named, the classes compared as a set, the names in palette order and the root class in composition order, no screenshot changing, a second run changing nothing', /compact ghost/.test(section) && /base state is never named/.test(section) && /as a set/.test(section) && /order of the palette/.test(section) && /as the composed result holds it, spacing included/.test(section) && /no screenshot/.test(section) && /second run changes nothing/.test(section) && !/does not try every subset/.test(section));
    check('UI-DSG-74 the text says a copy whose classes fit states that conflict is `CONVERT-UNMATCHED` with `states conflict at <place>: <S1>,<S2>`, the place and states as EMBED-STATE-CONFLICT names them, and how it is cleared', /states conflict at <place>: <S1>,<S2>/.test(section) && /EMBED-STATE-CONFLICT/.test(section) && /no longer conflict/.test(section) && /overrides it/.test(section) && /more than 12 candidate states, judged before any conflict/.test(section));
    check('UI-DSG-75 the text says a copy that matches two sets or more is `CONVERT-AMBIGUOUS` with `combinations <set> <set>`, names in palette order joined by a comma, the usual cause, and how it is cleared', /combinations <set> <set>/.test(section) && /joined by a comma/.test(section) && /already make/.test(section) && /only one set gives the copy/.test(section) && /one state matches alone is converted to that state/.test(section) && /same smallest size/.test(section) && /fewer states is converted in preference to a larger one/.test(section));
    check('UI-DSG-76 the text says marks are inferred only from copies aligned with one state, a copy that matches a set of several states feeding none, and a place no sample marks is CONVERT-UNMATCHED cleared by a mark written by hand in the sample of the base state or of a state', /aligned with one state/.test(section) && /before any copy is compared with a set/.test(section) && /still feeds the single state/.test(section) && /no sample marks/.test(section) && /base state or of one of the states by hand/.test(section));
  }

  finish('ui-web-embed convert of a combination of states (an unmarked copy that equals the composition of several states becomes the instance that names them: the example, the order of the classes, parent classes and overrides, ambiguity and conflict findings, no base state, no change, the nearest set, fills, the pairing bound, the compositions built, the text the Designer reads)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
