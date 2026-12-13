// tests/lib/ui-web-embed-convert-attr-order-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the order of the attributes of a start tag in
// `ui-web-embed.cjs convert` (facts UI-WEB-479 to UI-WEB-484, UI-DSG-108, UI-DSG-109): two start tags are equal in the comparison when they hold the
// same attributes whatever their order (a tag that repeats a name is compared as written), a copy that equals its expansion only up to that order is
// converted with each such start tag written in the order of the expansion, the whitespace of the tag where the copy has it and every value byte for
// byte, and a second `convert` changes nothing. The command runs in process on a fixture project of neutral elements; no Storybook, no browser.
// Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish, readText } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page');
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const at = (n) => `${PAGE}:${n}`;

// A chip: a root with three attributes after `data-ds` and `class`, and an inner element with a text mark and two attributes.
const CHIP = '<div data-ds="DS-CHIP@1" class="chip" id="c" role="note"><span class="chip__t" lang="en" dir="ltr" data-ds-text="label">Go</span></div>\n';
// A toggle of three states: `on` and `big` each add a class, so the copy of both is a set of states. The sample holds an inner element too.
const tog = (cls) => `<button data-ds="DS-TOG@1" class="${cls}" type="button" title="t"><i class="tog__i" lang="en" dir="ltr"></i></button>\n`;
const TOG = { default: tog('tog'), on: tog('tog tog-on'), big: tog('tog tog-big') };
// A panel whose sample holds one chip as an instance (it carries the text of the chip as a mark that passes through).
const PANEL = '<section data-ds="DS-PANEL@1" class="panel" id="p" role="group"><div class="panel__body"><div data-ds="DS-CHIP@1" class="chip" id="c" role="note" data-ds-state="default"><span class="chip__t" lang="en" dir="ltr">Go</span></div></div></section>\n';
// A sample whose root and whose inner element repeat an attribute name.
const DUP = '<p data-ds="DS-DUP@1" class="dup" id="d" title="a" title="b"><i class="dup__i" lang="en" lang="de" dir="ltr"></i></p>\n';
// A sample whose inner element alone repeats attribute names.
const DUP2 = '<p data-ds="DS-DUP2@1" class="dup2" id="d"><i class="dup2__i" lang="en" lang="de" dir="ltr"></i></p>\n';
// A note without any mark: the text and an optional attribute are inferred from the copies.
const NOTE = '<p data-ds="DS-NOTE@1" class="note" lang="en">Hello</p>\n';
// A void element, and one whose tag is closed with `/>`.
const PIC = '<img data-ds="DS-PIC@1" class="pic" alt="x" src="a.png">\n';

// An element with a slot whose default content holds a start tag: the content is the expansion's when the copy equals it, and the copy's own
// bytes when the copy fills the slot.
const SLT = '<div data-ds="DS-SLT@1" class="slt"><p class="slt__body" lang="en" data-ds-slot="body"><span class="a" id="i" title="t">Default</span></p></div>\n';
// A box with a slot that a card embeds and closes: the card fills the slot itself, so the start tag of its node holds the records of the expansion.
const BOXC = '<div data-ds="DS-BOXC@1" class="boxc"><div class="boxc__body" data-ds-slot="body">Empty</div></div>\n';
const CARD = '<section data-ds="DS-CARD@1" class="card"><div data-ds="DS-BOXC@1" class="boxc" data-ds-state="default"><div class="boxc__body" data-ds-slot="body" data-ds-closed-slot="body">Empty</div></div></section>\n';
// An owned attribute (`data-x`) and an override of a text-valued attribute (`title@title`): the copy carries its own values.
const OWN = '<a data-ds="DS-OWN@1" class="own" href="#" data-ds-attr="data-x" data-x="none">Go</a>\n';
const OVR = '<a data-ds="DS-OVR@1" class="ovr" href="#" title="Go" data-ds-text="title@title">Go</a>\n';
// A link that owns its `href` and a field that embeds one: a copy of the field holds the record of the link as written.
const LNK = '<a data-ds="DS-LNK@1" class="lnk" href="#" data-ds-attr="href">Go</a>\n';
const FLD = '<label data-ds="DS-FLD@1" class="fld"><span class="fld__name">Name</span><a data-ds="DS-LNK@1" class="lnk" href="/n" data-ds-state="default" data-ds-attr="href">Go</a></label>\n';

// A box whose slot node holds two attributes besides its record, and a card that embeds it and closes the slot: a copy without the records at that node
// takes the tag of the expansion whole.
const BOXD = '<div data-ds="DS-BOXD@1" class="boxd"><div class="boxd__body" lang="en" data-ds-slot="body">Empty</div></div>\n';
const CARDD = '<section data-ds="DS-CARDD@1" class="cardd"><div data-ds="DS-BOXD@1" class="boxd" data-ds-state="default"><div class="boxd__body" lang="en" data-ds-slot="body" data-ds-closed-slot="body">Empty</div></div></section>\n';

const ELEMENTS = [['boxd', 'DS-BOXD', { default: BOXD }], ['cardd', 'DS-CARDD', { default: CARDD }], ['slt', 'DS-SLT', { default: SLT }], ['boxc', 'DS-BOXC', { default: BOXC }], ['card', 'DS-CARD', { default: CARD }], ['own', 'DS-OWN', { default: OWN }], ['ovr', 'DS-OVR', { default: OVR }], ['lnk', 'DS-LNK', { default: LNK }], ['fld', 'DS-FLD', { default: FLD }], ['chip', 'DS-CHIP', { default: CHIP }], ['tog', 'DS-TOG', TOG], ['panel', 'DS-PANEL', { default: PANEL }], ['dup', 'DS-DUP', { default: DUP }], ['dup2', 'DS-DUP2', { default: DUP2 }], ['note', 'DS-NOTE', { default: NOTE }], ['pic', 'DS-PIC', { default: PIC }]];

function passport(id, dir, names) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: names.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}
// A project of the elements above and a page; `only` keeps the elements named, `files` replaces or adds files.
function project(files = {}, only = null) {
  const root = tmp('ui-web-embed-convert-attr-order');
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
const squash = (s) => s.replace(/\s+/g, '');

(async () => {
  // ---- UI-WEB-479 UI-WEB-481: a copy of one state with the attributes of the root and of an inner element in another order ----------------------------
  {
    const copy = '<div role="note" id="c" class="chip" data-ds="DS-CHIP@1"><span dir="ltr" lang="en" class="chip__t">Hi</span></div>';
    const root = project({ [PAGE]: page(copy) }, ['DS-CHIP']);
    const r = await conv(root);
    eq('UI-WEB-479 a copy that holds the attributes of the sample in another order, at the root and at an inner element, is converted', `0 CONVERT-COPY ${at(3)} DS-CHIP default|${SUMMARY(0, 1, 0, 0)}`, sum(r));
    const written = '<div data-ds="DS-CHIP@1" class="chip" id="c" role="note" data-ds-state="default"><span class="chip__t" lang="en" dir="ltr" data-ds-text="label">Hi</span></div>';
    eq('UI-WEB-481 each start tag is written in the order of the expansion, the instance marks after the last attribute', page(written), read(root, PAGE));
    // UI-WEB-482: a second run changes nothing, and the first refresh writes nothing but whitespace.
    const before = read(root, PAGE);
    eq('UI-WEB-482 a second convert finds the instance and changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root)));
    eq('UI-WEB-482 and the file is as it was', before, read(root, PAGE));
    const refreshed = await exec(root, 'refresh');
    eq('UI-WEB-482 the first refresh exits 0', 0, refreshed.code);
    eq('UI-WEB-482 UI-WEB-211 and what it writes is whitespace only', squash(before), squash(read(root, PAGE)));
    eq('UI-WEB-482 and `check` finds no drift after it', 0, (await exec(root, 'check')).code);
  }

  // ---- UI-WEB-484: the whitespace of a reordered start tag keeps its places, a tag already in the order keeps every byte ----------------------------
  {
    const wrapped = '<div\n    role="note"\n    id="c"\n  class="chip" data-ds="DS-CHIP@1"><span\n  dir="ltr"   lang="en"\n class="chip__t"\n>Go</span></div>';
    const root = project({ [PAGE]: page(wrapped) }, ['DS-CHIP']);
    eq('UI-WEB-484 UI-WEB-479 a wrapped start tag in another order is converted', `0 CONVERT-COPY ${at(3)} DS-CHIP default|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(root)));
    const written = '<div\n    data-ds="DS-CHIP@1"\n    class="chip"\n  id="c" role="note" data-ds-state="default"><span\n  class="chip__t"   lang="en"\n dir="ltr"\n>Go</span></div>';
    eq('UI-WEB-484 the gaps stay where the copy has them (after the name, between the attributes, before `>`) and the attributes take the places of the new order', page(written), read(root, PAGE));
    // UI-WEB-482: with the layout of the copy that differs from the sample's, the first refresh changes whitespace only and then nothing is left to write.
    eq('UI-WEB-482 UI-WEB-211 the first refresh of the wrapped copy writes whitespace only', 0, (await exec(root, 'refresh')).code);
    eq('UI-WEB-482 UI-WEB-211 and it is the expansion up to whitespace: the order of the attributes is not rewritten', squash(page(written)), squash(read(root, PAGE)));
    eq('UI-WEB-482 and the second refresh writes nothing', '0 ui-web-embed: OK (0 refreshed, 1 unchanged)', sum(await exec(root, 'refresh')));
    const same = '<div\n    data-ds="DS-CHIP@1"\n    class="chip"\n  id="c" role="note"><span\n  class="chip__t"   lang="en"\n dir="ltr"\n>Go</span></div>';
    const root2 = project({ [PAGE]: page(same) }, ['DS-CHIP']);
    await conv(root2);
    eq('UI-WEB-484 UI-WEB-482 a copy whose attributes already stand in the order of the expansion keeps every byte of its tags: only the marks are added', page(written), read(root2, PAGE));
    // A value is written byte for byte: a single quote, an entity and a space inside the value are kept as the copy has them.
    const quoted = '<div role=\'note\' id = "c" class="chip" data-ds="DS-CHIP@1"><span dir="ltr" lang="en" class="chip__t">Go</span></div>';
    const root3 = project({ [PAGE]: page(quoted) }, ['DS-CHIP']);
    eq('UI-WEB-481 whitespace around `=` is still compared as written: a copy that differs there is no match', 1, (await conv(root3)).code);
    const entity = '<div role="note" id="c" class="chip" data-ds="DS-CHIP@1"><span dir="ltr" lang="en" class="chip__t">A &amp; B</span></div>';
    const root4 = project({ [PAGE]: page(entity) }, ['DS-CHIP']);
    await conv(root4);
    check('UI-WEB-481 the value of an override and the attributes are written as the copy has them', read(root4, PAGE).includes('data-ds-state="default"><span class="chip__t" lang="en" dir="ltr" data-ds-text="label">A &amp; B</span>'), read(root4, PAGE));
  }

  // ---- UI-WEB-479: a start tag of the copy whose attribute differs is no match, and the finding names the attribute, never the order -----------------
  {
    const inOrder = '<div data-ds="DS-CHIP@1" class="chip" id="other" role="note"><span class="chip__t" lang="en" dir="ltr">Go</span></div>';
    const shuffled = '<div role="note" id="other" class="chip" data-ds="DS-CHIP@1"><span dir="ltr" lang="en" class="chip__t">Go</span></div>';
    const a = await conv(project({ [PAGE]: page(inOrder) }, ['DS-CHIP']));
    const b = await conv(project({ [PAGE]: page(shuffled) }, ['DS-CHIP']));
    eq('UI-WEB-479 a copy in the order of the sample with another value of `id` is unmatched at the attribute', `1 CONVERT-UNMATCHED ${at(3)} DS-CHIP no state matches; default first differs at line 3: attribute id|${SUMMARY(0, 0, 1, 0)}`, sum(a));
    eq('UI-WEB-479 the same copy in another order gives the same finding: the order is never the reason', sum(a), sum(b));
    const letter = '<div Role="note" id="c" class="chip" data-ds="DS-CHIP@1"><span class="chip__t" lang="en" dir="ltr">Go</span></div>';
    eq('UI-WEB-479 the letter case of a name is compared: `Role` is another attribute than `role`', 1, (await conv(project({ [PAGE]: page(letter) }, ['DS-CHIP']))).code);
    const missing = '<div role="note" class="chip" data-ds="DS-CHIP@1"><span class="chip__t" lang="en" dir="ltr">Go</span></div>';
    eq('UI-WEB-479 an attribute the copy lacks is no match, in any order', 1, (await conv(project({ [PAGE]: page(missing) }, ['DS-CHIP']))).code);
    const extra = '<div role="note" id="c" class="chip" data-ds="DS-CHIP@1" hidden><span class="chip__t" lang="en" dir="ltr">Go</span></div>';
    eq('UI-WEB-479 an attribute the sample lacks is no match, in any order', 1, (await conv(project({ [PAGE]: page(extra) }, ['DS-CHIP']))).code);
    // The closing `>` or `/>` is part of the tag.
    const closed = '<img alt="x" class="pic" src="a.png" data-ds="DS-PIC@1"/>';
    const open = '<img alt="x" class="pic" src="a.png" data-ds="DS-PIC@1">';
    eq('UI-WEB-479 the closing `/>` against the `>` of the sample is a difference', 1, (await conv(project({ [PAGE]: page(closed) }, ['DS-PIC']))).code);
    eq('UI-WEB-479 and the same attributes with the closing of the sample are converted', `0 CONVERT-COPY ${at(3)} DS-PIC default|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(project({ [PAGE]: page(open) }, ['DS-PIC']))));
  }

  // ---- UI-WEB-479 UI-WEB-481: a copy of a set of several states -----------------------------------------------------------------------------------
  {
    const copy = '<button title="t" type="button" class="tog tog-big tog-on" data-ds="DS-TOG@1"><i dir="ltr" class="tog__i" lang="en"></i></button>';
    const root = project({ [PAGE]: page(copy) }, ['DS-TOG']);
    eq('UI-WEB-479 UI-WEB-230 a copy of two states whose attributes stand in another order than the sample writes them is converted to the set', `0 CONVERT-COPY ${at(3)} DS-TOG on,big|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(root)));
    const written = '<button data-ds="DS-TOG@1" class="tog tog-on tog-big" type="button" title="t" data-ds-state="on big"><i class="tog__i" lang="en" dir="ltr"></i></button>';
    eq('UI-WEB-481 the root and the inner element take the order of the expansion, the root class value is the composition\'s', page(written), read(root, PAGE));
    const before = read(root, PAGE);
    eq('UI-WEB-482 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root)));
    eq('UI-WEB-482 and the first refresh writes whitespace only', 0, (await exec(root, 'refresh')).code);
    eq('UI-WEB-482 UI-WEB-211 the converted copy and its refresh are the same up to whitespace', squash(before), squash(read(root, PAGE)));
    // The class of the root is written in the order of the composition whatever its place: the class is part of the same write (UI-WEB-233).
    const spaced = '<button class="tog  tog-on  tog-big" type="button" data-ds="DS-TOG@1" title="t"><i class="tog__i" lang="en" dir="ltr"></i></button>';
    const root2 = project({ [PAGE]: page(spaced) }, ['DS-TOG']);
    await conv(root2);
    eq('UI-WEB-481 UI-WEB-203 the root `class` of a set moved to another place is written once, with the composition\'s value', page('<button data-ds="DS-TOG@1" class="tog tog-on tog-big" type="button" title="t" data-ds-state="on big"><i class="tog__i" lang="en" dir="ltr"></i></button>'), read(root2, PAGE));
  }

  // ---- UI-WEB-479 UI-WEB-481: the roots of the copies nested in a copy -------------------------------------------------------------------------------
  {
    const inner = '<div role="note" id="c" class="chip" data-ds="DS-CHIP@1"><span dir="ltr" lang="en" class="chip__t">Go</span></div>';
    const outer = `<section role="group" id="p" class="panel" data-ds="DS-PANEL@1"><div class="panel__body">${inner}</div></section>`;
    const root = project({ [PAGE]: page(outer) }, ['DS-CHIP', 'DS-PANEL']);
    const r = await conv(root);
    eq('UI-WEB-479 the nested copy and the copy that holds it, both in another order, are converted', `0 CONVERT-COPY ${at(3)} DS-CHIP default|CONVERT-COPY ${at(3)} DS-PANEL default|${SUMMARY(0, 2, 0, 0)}`, sum(r));
    const written = '<section data-ds="DS-PANEL@1" class="panel" id="p" role="group" data-ds-state="default"><div class="panel__body"><div data-ds="DS-CHIP@1" class="chip" id="c" role="note" data-ds-state="default"><span class="chip__t" lang="en" dir="ltr">Go</span></div></div></section>';
    eq('UI-WEB-481 the root of the nested copy is written in the order of the expansion as the root of the outer copy is', page(written), read(root, PAGE));
    eq('UI-WEB-482 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root)));
  }

  // ---- UI-WEB-480: a start tag that repeats an attribute name is compared as written -----------------------------------------------------------------
  {
    const same = '<p data-ds="DS-DUP@1" class="dup" id="d" title="a" title="b"><i class="dup__i" lang="en" lang="de" dir="ltr"></i></p>';
    const rootSame = project({ [PAGE]: page(same) }, ['DS-DUP']);
    eq('UI-WEB-480 a copy with the repeated names in the order of the sample is converted, every byte of its tags kept', `0 CONVERT-COPY ${at(3)} DS-DUP default|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(rootSame)));
    eq('UI-WEB-480 UI-WEB-484 and only the instance mark is added', page(same.replace('title="b">', 'title="b" data-ds-state="default">')), read(rootSame, PAGE));
    const moved = '<p data-ds="DS-DUP@1" class="dup" title="a" id="d" title="b"><i class="dup__i" lang="en" lang="de" dir="ltr"></i></p>';
    eq('UI-WEB-480 the same attributes with the repeated name in another place are no match', `1 CONVERT-UNMATCHED ${at(3)} DS-DUP no state matches; default first differs at line 3: attribute title|${SUMMARY(0, 0, 1, 0)}`, sum(await conv(project({ [PAGE]: page(moved) }, ['DS-DUP']))));
    const shifted = '<p id="d" data-ds="DS-DUP@1" class="dup" title="a" title="b"><i class="dup__i" lang="en" lang="de" dir="ltr"></i></p>';
    eq('UI-WEB-480 UI-WEB-479 a tag that repeats a name is compared as written as a whole: another order of the other attributes is no match either', 1, (await conv(project({ [PAGE]: page(shifted) }, ['DS-DUP']))).code);
    // The other start tags of the same copy are compared as a set: the root is reordered, the inner tag with the repeated names is as written.
    const mixed = '<p id="d" title="a" title="b" class="dup" data-ds="DS-DUP@1"><i class="dup__i" lang="en" lang="de" dir="ltr"></i></p>';
    eq('UI-WEB-480 the repeated name of the root is compared as written, so this copy is no match', 1, (await conv(project({ [PAGE]: page(mixed) }, ['DS-DUP']))).code);
    const swapped = '<p data-ds="DS-DUP@1" class="dup" id="d" title="a" title="b"><i dir="ltr" class="dup__i" lang="en" lang="de"></i></p>';
    eq('UI-WEB-480 the inner tag that repeats a name in another order is no match', 1, (await conv(project({ [PAGE]: page(swapped) }, ['DS-DUP']))).code);
  }

  // ---- UI-WEB-480: only the tag that repeats the name is compared as written, the other tags of the copy are compared as a set -------------------------
  {
    const copy = '<p id="d" class="dup2" data-ds="DS-DUP2@1"><i class="dup2__i" lang="en" lang="de" dir="ltr"></i></p>';
    const root = project({ [PAGE]: page(copy) }, ['DS-DUP2']);
    eq('UI-WEB-480 UI-WEB-479 the root in another order is converted although the inner tag of the same copy repeats a name', `0 CONVERT-COPY ${at(3)} DS-DUP2 default|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(root)));
    eq('UI-WEB-481 UI-WEB-480 the root is written in the order of the expansion and the inner tag as written', page('<p data-ds="DS-DUP2@1" class="dup2" id="d" data-ds-state="default"><i class="dup2__i" lang="en" lang="de" dir="ltr"></i></p>'), read(root, PAGE));
  }

  // ---- UI-WEB-483: the order is no difference in the alignment of a copy, so the marks inferred are those of the copy in the order of the sample --------
  {
    const run = async (copy) => {
      const root = project({ [PAGE]: page(copy) }, ['DS-NOTE']);
      const r = await conv(root);
      return { r, sample: read(root, SAMPLE('note')), page: read(root, PAGE) };
    };
    const a = await run('<p data-ds="DS-NOTE@1" class="note" lang="en">Bye</p>');
    const b = await run('<p lang="en" class="note" data-ds="DS-NOTE@1">Bye</p>');
    eq('UI-WEB-483 UI-WEB-198 a copy that differs at the text only is aligned whatever the order of its attributes: the same mark is written into the sample', a.sample, b.sample);
    check('UI-WEB-483 UI-WEB-199 the mark is the text mark of the element', a.sample.includes('data-ds-text="text-1"'), a.sample);
    eq('UI-WEB-483 the same lines but for the line numbers of the marks', sum(a.r), sum(b.r));
    eq('UI-WEB-483 UI-WEB-481 the copy is converted in the order of the expansion, the same as the copy in that order', a.page, b.page);
    // An optional attribute (UI-WEB-465, UI-WEB-468) that the copy holds in front of the other attributes is aligned and written at the end.
    const c = await run('<p data-ds="DS-NOTE@1" class="note" lang="en" title="Tip">Hello</p>');
    const d = await run('<p title="Tip" lang="en" class="note" data-ds="DS-NOTE@1">Hello</p>');
    check('UI-WEB-468 UI-WEB-483 the attribute the sample lacks becomes an optional entry for the copy that holds it in any place', c.sample.includes('data-ds-text="title-1@title"') && d.sample === c.sample, d.sample);
    eq('UI-WEB-466 UI-WEB-481 and the converted copy holds it where UI-WEB-465 puts it, the same as the copy that held it at the end', c.page, d.page);
    eq('UI-WEB-466 UI-WEB-465 the attribute is the last one of the converted copy, after the records of the instance', page('<p data-ds="DS-NOTE@1" class="note" lang="en" data-ds-state="default" data-ds-text="title-1@title" title="Tip">Hello</p>'), d.page);
    eq('UI-WEB-483 the lines of both runs are the same', sum(c.r), sum(d.r));
  }

  // ---- UI-WEB-481 UI-WEB-203: the content of a slot that the copy leaves as the default is the expansion's, a fill is the copy's own bytes -------------
  {
    // (a) The content equals the default up to the order of the attributes of its tag: it is written in the order of the expansion.
    const def = '<div data-ds="DS-SLT@1" class="slt"><p lang="en" class="slt__body"><span title="t" id="i" class="a">Default</span></p></div>';
    const rootA = project({ [PAGE]: page(def) }, ['DS-SLT']);
    eq('UI-WEB-479 a copy whose default slot content and slot element hold their attributes in another order is converted', `0 CONVERT-COPY ${at(3)} DS-SLT default|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(rootA)));
    eq('UI-WEB-481 the slot element and the default content take the order of the expansion', page('<div data-ds="DS-SLT@1" class="slt" data-ds-state="default"><p class="slt__body" lang="en"><span class="a" id="i" title="t">Default</span></p></div>'), read(rootA, PAGE));
    // (b) The slot is filled: the fill is the copy's own markup and its bytes stay, the slot element is rewritten and gets its record.
    const fill = '<div data-ds="DS-SLT@1" class="slt"><p lang="en" class="slt__body"><span title="t" id="i" class="a">fill</span></p></div>';
    const rootB = project({ [PAGE]: page(fill) }, ['DS-SLT']);
    eq('UI-WEB-479 UI-WEB-203 a filled slot: the copy is converted', `0 CONVERT-COPY ${at(3)} DS-SLT default|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(rootB)));
    eq('UI-WEB-481 UI-WEB-203 the fill keeps every byte of the copy (its attributes stay in the order of the copy), the slot element is in the order of the expansion', page('<div data-ds="DS-SLT@1" class="slt" data-ds-state="default"><p class="slt__body" lang="en" data-ds-slot="body"><span title="t" id="i" class="a">fill</span></p></div>'), read(rootB, PAGE));
    eq('UI-WEB-482 and a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(rootB)));
  }

  // ---- UI-WEB-481: a reorder together with an owned attribute, an override of a text-valued attribute and a record of a nested instance ------------------
  {
    const own = '<a data-x="v" href="#" class="own" data-ds="DS-OWN@1">Go</a>';
    const rootO = project({ [PAGE]: page(own) }, ['DS-OWN']);
    eq('UI-WEB-479 UI-WEB-254 a copy with an owned attribute and its attributes in another order is converted', `0 CONVERT-COPY ${at(3)} DS-OWN default|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(rootO)));
    eq('UI-WEB-481 UI-WEB-257 the tag is in the order of the expansion, the owned attribute where the sample holds it', page('<a data-ds="DS-OWN@1" class="own" href="#" data-x="v" data-ds-state="default" data-ds-attr="data-x">Go</a>'), read(rootO, PAGE));
    eq('UI-WEB-482 and the tree is check-clean', 0, (await exec(rootO, 'check')).code);
    const ovr = '<a title="Other" href="#" class="ovr" data-ds="DS-OVR@1">Go</a>';
    const rootV = project({ [PAGE]: page(ovr) }, ['DS-OVR']);
    eq('UI-WEB-479 a copy whose text-valued attribute has its own value and stands in another order is converted', `0 CONVERT-COPY ${at(3)} DS-OVR default|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(rootV)));
    eq('UI-WEB-481 the value of the override is kept byte for byte, the tag is in the order of the expansion', page('<a data-ds="DS-OVR@1" class="ovr" href="#" title="Other" data-ds-state="default" data-ds-text="title@title">Go</a>'), read(rootV, PAGE));
    eq('UI-WEB-482 and the tree is check-clean', 0, (await exec(rootV, 'check')).code);
    // The copy holds the record of its nested instance, as written, in another order.
    const rec = '<label class="fld" data-ds="DS-FLD@1"><span class="fld__name">Name</span><a data-ds-attr="href" href="/inbox" data-ds-state="default" class="lnk" data-ds="DS-LNK@1">Go</a></label>';
    const rootR = project({ [PAGE]: page(rec) }, ['DS-LNK', 'DS-FLD']);
    eq('UI-WEB-479 UI-WEB-455 a copy that holds the record of a nested instance and stands in another order is converted', `0 CONVERT-COPY ${at(3)} DS-FLD default|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(rootR)));
    eq('UI-WEB-481 UI-WEB-455 both tags are written in the order of the expansion, the nested one with its record', page('<label data-ds="DS-FLD@1" class="fld" data-ds-state="default"><span class="fld__name">Name</span><a data-ds="DS-LNK@1" class="lnk" href="/inbox" data-ds-state="default" data-ds-attr="href">Go</a></label>'), read(rootR, PAGE));
    eq('UI-WEB-482 and the tree is check-clean', 0, (await exec(rootR, 'check')).code);
  }

  // ---- UI-WEB-479 UI-WEB-481: the start tag of a closed slot of a nested instance holds records, and their order is no difference -------------------------
  {
    const mk = (tag) => `<section data-ds="DS-CARD@1" class="card"><div data-ds="DS-BOXC@1" class="boxc" data-ds-state="default">${tag}</div></section>`;
    for (const [what, tag] of [['the slot record first', '<div data-ds-slot="body" class="boxc__body" data-ds-closed-slot="body">Empty</div>'], ['the closed attribute first', '<div data-ds-closed-slot="body" class="boxc__body" data-ds-slot="body">Empty</div>'], ['the closed attribute in the middle', '<div class="boxc__body" data-ds-closed-slot="body" data-ds-slot="body">Empty</div>']]) {
      const root = project({ [PAGE]: page(mk(tag)) }, ['DS-BOXC', 'DS-CARD']);
      eq(`UI-WEB-479 UI-WEB-404 a copy with the records of a closed slot in another order (${what}) is converted`, `0 CONVERT-COPY ${at(3)} DS-CARD default|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(root)));
      eq(`UI-WEB-481 UI-WEB-404 (${what}) the tag is written in the order of the expansion`, page(mk('<div class="boxc__body" data-ds-slot="body" data-ds-closed-slot="body">Empty</div>').replace('class="card">', 'class="card" data-ds-state="default">')), read(root, PAGE));
      eq(`UI-WEB-482 (${what}) the tree is check-clean and a second convert changes nothing`, `0|0 ${SUMMARY(0, 0, 0, 0)}`, `${(await exec(root, 'check')).code}|${sum(await conv(root))}`);
    }
  }

  // ---- UI-WEB-481: the tag of a closed node that the expansion's tag replaces whole is not written twice ---------------------------------------------------
  {
    const mk = (tag) => `<section data-ds="DS-CARDD@1" class="cardd"><div data-ds="DS-BOXD@1" class="boxd" data-ds-state="default">${tag}</div></section>`;
    const written = page(mk('<div class="boxd__body" lang="en" data-ds-slot="body" data-ds-closed-slot="body">Empty</div>').replace('class="cardd">', 'class="cardd" data-ds-state="default">'));
    for (const [what, tag] of [['with neither the records nor the closed attribute', '<div lang="en" class="boxd__body">Empty</div>'], ['with the closed attribute and no record', '<div data-ds-closed-slot="body" lang="en" class="boxd__body">Empty</div>']]) {
      const root = project({ [PAGE]: page(mk(tag)) }, ['DS-BOXD', 'DS-CARDD']);
      eq(`UI-WEB-479 UI-WEB-442 a copy ${what}, its attributes in another order, is converted`, `0 CONVERT-COPY ${at(3)} DS-CARDD default|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(root)));
      eq(`UI-WEB-481 UI-WEB-442 (${what}) the tag is the expansion's, in its order, written once`, written, read(root, PAGE));
      eq(`UI-WEB-482 (${what}) the tree is check-clean and a second convert changes nothing`, `0|0 ${SUMMARY(0, 0, 0, 0)}`, `${(await exec(root, 'check')).code}|${sum(await conv(root))}`);
    }
  }

  // ---- UI-DSG-108 UI-DSG-109: the text the layer gives the Designer -----------------------------------------------------------------------------------------
  {
    const style = readText(path.join(fx.repo, 'stack', 'ui-web', 'style.md'));
    const section = style.slice(style.indexOf('<!-- id: embedded -->'), style.indexOf('<!-- id: baselines -->'));
    check('UI-DSG-108 UI-WEB-479 the text says that the order of the attributes of a start tag does not matter to `convert`, which compares them as a set and never makes the order a finding', /order of the attributes of a start tag does not matter to `convert`/.test(section) && /as a set/.test(section) && /never the reason of a finding/.test(section));
    check('UI-DSG-108 UI-WEB-481 it says that `convert` writes each such start tag in the order of the expansion, values byte for byte, the whitespace of the tag where the copy has it', /in the order of the expansion, every value byte for byte and the whitespace of the tag where the copy has it/.test(section));
    check('UI-DSG-108 UI-WEB-482 UI-DSG-65 it says that a second run changes nothing, the first `refresh` writes whitespace only and no baseline is retaken', /a second run changes nothing, the first `refresh` writes whitespace only, and no baseline is retaken/.test(section));
    check('UI-DSG-109 UI-WEB-480 it says that a start tag that repeats an attribute name is compared as written, order included, and how a copy left unconverted for that reason is cleared', /repeats an attribute name is the one exception: it is compared as written, order included/.test(section) && /removing the repeated attribute, or mark the copy as an instance by hand/.test(section));
  }

  finish('ui-web-embed convert attribute order (a start tag is compared as a set of attributes, a name that repeats is compared as written, a copy equal up to the order is converted in the order of the expansion with the whitespace in its places and a second run changes nothing, the alignment of a copy ignores the order, the Designer text)');
})();
