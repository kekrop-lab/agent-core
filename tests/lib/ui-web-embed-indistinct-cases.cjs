// tests/lib/ui-web-embed-indistinct-cases.cjs -- the cases of tests/ui-web-embed.test.sh for two states of one element that differ only at
// places an instance owns (facts UI-WEB-390 to UI-WEB-394, UI-DSG-80, UI-DSG-81, and the facts they edit, named in the label of each case:
// UI-WEB-163, UI-WEB-333, UI-DSG-71): `check` and `refresh` print `EMBED-STATE-INDISTINCT <file>:<line> <ID> <S1> <S2>` on the second sample
// of each such pair, with or without an instance, whatever `--only` and `--elements` select, and `refresh` never writes a sample for it. The
// fixture is a project of neutral elements (a panel, a box that the panel embeds, a page); no Storybook, no browser. The command runs in
// process. Node core only.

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

// A panel sample: the root with its classes and the inner markup; the line of the start tag is 1.
const panel = (inner, root = 'panel') => `<section data-ds="DS-PANEL@1" class="${root}">\n${inner}\n</section>\n`;
// The box: a label (a text mark) and a body (a slot). A panel embeds it as an instance, so its marks pass through the panel.
const BOX = '<div data-ds="DS-BOX@1" class="box"><span class="box__label" data-ds-text="label">Box</span><div class="box__body" data-ds-slot="body">Empty</div></div>\n';
// The expansion of an instance of the box with the label and the body written (the refreshed form, so the sample is no drift).
const box = (label, body) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label" data-ds-text="label">${label}</span><div class="box__body" data-ds-slot="body">${body}</div></div>`;

function passport(id, dir, states) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}

// `states` maps a state of the panel to its sample text; `files` replaces or adds files by repo-relative path (null removes one).
function project(states, files = {}, panelExtra = {}) {
  const root = tmp('ui-web-embed-indistinct');
  const elements = [['panel', 'DS-PANEL', Object.keys(states)], ['box', 'DS-BOX', ['default']], ['page', 'DS-PAGE', ['default']]];
  for (const [dir, id, names] of elements) {
    put(root, `${DIR(dir)}/design/${dir}.json`, { ...passport(id, DIR(dir), names), ...(dir === 'panel' ? panelExtra : {}) });
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
  }
  for (const [name, text] of Object.entries(states)) put(root, SAMPLE('panel', name), text);
  put(root, SAMPLE('box'), BOX);
  put(root, PAGE, '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n');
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
// The finding of a pair, at the sample of the state that comes second.
// UI-WEB-666: the tail of a pair that closing the slot of the box would separate.
const TAIL = '; the samples differ only inside slot "body" of DS-BOX: data-ds-closed-slot="body" on it, directly behind data-ds-slot, in every state sample makes that content part of the state';
const IND = (second, s1, s2, line = 1, id = 'DS-PANEL') => `EMBED-STATE-INDISTINCT ${SAMPLE('panel', second)}:${line} ${id} ${s1} ${s2}`;
const OK_CHECK = 'ui-web-embed: OK (0 checked, 0 unmarked)';

(async () => {
  // ---- UI-WEB-390, UI-WEB-391: the four places an instance owns, one pair of states each, on check and on refresh ----------------------------
  const owned = {
    'a slot that the panel passes through from the box (UI-WEB-333): the content of the slot differs': { default: panel(`  ${box('Box', 'A')}`), loading: panel(`  ${box('Box', 'B')}`) },
    'a text that the panel passes through from the box (UI-WEB-333): the text differs': { default: panel(`  ${box('One', 'Empty')}`), loading: panel(`  ${box('Two', 'Empty')}`) },
    'a text mark of the panel itself: the default text differs': { default: panel('  <h2 class="panel__title" data-ds-text="title">One</h2>'), loading: panel('  <h2 class="panel__title" data-ds-text="title">Two</h2>') },
    'a slot of the panel itself: the default content differs': { default: panel('  <div class="panel__body" data-ds-slot="body">One</div>'), loading: panel('  <div class="panel__body" data-ds-slot="body">Two <b>x</b></div>') },
    'an attribute entry of the panel itself: the value differs': { default: panel('  <a class="panel__link" data-ds-text="hint@title" title="One">go</a>'), loading: panel('  <a class="panel__link" data-ds-text="hint@title" title="Two">go</a>') },
    'an attribute that the panel declares owned: the value differs': { default: panel('  <p class="panel__row" data-ds-attr="data-count" data-count="1">row</p>'), loading: panel('  <p class="panel__row" data-ds-attr="data-count" data-count="2">row</p>') },
    'an attribute that the panel declares owned (UI-WEB-396): present in one state straight after the record, absent in the other, in the middle of the start tag': { default: panel('  <p data-ds-attr="data-n" data-n="a" id="x" class="r">row</p>'), loading: panel('  <p data-ds-attr="data-n" id="x" class="r">row</p>') },
    'an owned attribute at the same place in the start tag with another value (UI-WEB-396)': { default: panel('  <p class="r" data-ds-attr="data-n" data-n="a">row</p>'), loading: panel('  <p class="r" data-ds-attr="data-n" data-n="b">row</p>') },
    'an attribute that the panel declares owned: present in one state and absent in the other': { default: panel('  <p class="panel__row" data-ds-attr="data-count" data-count="1">row</p>'), loading: panel('  <p class="panel__row" data-ds-attr="data-count">row</p>') },
  };
  for (const [what, states] of Object.entries(owned)) {
    const root = project(states);
    const before = read(root, SAMPLE('panel', 'loading'));
    const line = `${IND('loading', 'default', 'loading')}${what.includes('(UI-WEB-333): the content of the slot') ? TAIL : ''}`;
    eq(`UI-WEB-390 UI-WEB-392 check reports the pair that differs only at ${what}, with no instance in the project`, `1 ${line}`, sum(await exec(root, 'check')));
    eq(`UI-WEB-390 UI-WEB-394 refresh reports the same line and exits 1`, `1 ${line}`, sum(await exec(root, 'refresh')));
    eq(`UI-WEB-394 refresh leaves the sample of that pair as it is, byte for byte`, before, read(root, SAMPLE('panel', 'loading')));
  }

  // ---- UI-WEB-390, UI-WEB-391: a difference at a place no instance owns is never reported ---------------------------------------------------
  const distinct = {
    'a class of the root': { default: panel('  <p class="panel__row">row</p>'), loading: panel('  <p class="panel__row">row</p>', 'panel panel-loading') },
    'a text that no entry marks': { default: panel('  <p class="panel__row">row</p>'), loading: panel('  <p class="panel__row">rows</p>') },
    'the structure': { default: panel('  <p class="panel__row">row</p>'), loading: panel('  <p class="panel__row">row</p>\n  <i class="panel__spin"></i>') },
    'an attribute that no declaration owns': { default: panel('  <p class="panel__row" data-count="1">row</p>'), loading: panel('  <p class="panel__row" data-count="2">row</p>') },
    'a class of an element that carries an owned attribute': { default: panel('  <p class="panel__row" data-ds-attr="data-count" data-count="1">row</p>'), loading: panel('  <p class="panel__row panel__row--busy" data-ds-attr="data-count" data-count="1">row</p>') },
    'the place of an owned attribute in the start tag (UI-WEB-396): before the other attributes in one state, after them in the other': { default: panel('  <p class="r" data-ds-attr="data-n" data-n="a">row</p>'), loading: panel('  <p data-n="b" class="r" data-ds-attr="data-n">row</p>') },
    'the place of an owned attribute in the start tag (UI-WEB-396): the value first, then the record, against the record first': { default: panel('  <p data-n="a" data-ds-attr="data-n">row</p>'), loading: panel('  <p data-ds-attr="data-n" data-n="a">row</p>') },
    'an unmarked text and, besides, an owned text': { default: panel('  <h2 class="panel__title" data-ds-text="title">One</h2>\n  <p>a</p>'), loading: panel('  <h2 class="panel__title" data-ds-text="title">Two</h2>\n  <p>b</p>') },
    'a slot that one state marks and the other does not': { default: panel('  <div class="panel__body" data-ds-slot="body">One</div>'), loading: panel('  <div class="panel__body">One</div>') },
    'the name of a text mark': { default: panel('  <h2 class="panel__title" data-ds-text="title">One</h2>'), loading: panel('  <h2 class="panel__title" data-ds-text="heading">One</h2>') },
    'the tag of the content of a slot': { default: panel('  <section class="panel__body"><div data-ds-slot="body">One</div></section>'), loading: panel('  <section class="panel__body"><span class="x"></span><div data-ds-slot="body">One</div></section>') },
  };
  for (const [what, states] of Object.entries(distinct)) {
    const root = project(states);
    eq(`UI-WEB-390 UI-WEB-391 UI-WEB-396 a pair that also differs at ${what} is not reported by check`, `0 ${OK_CHECK}`, sum(await exec(root, 'check')));
    eq(`UI-WEB-390 UI-WEB-394 nor by refresh`, '0 ui-web-embed: OK (0 refreshed, 0 unchanged)', sum(await exec(root, 'refresh')));
  }
  {
    // The start tag of the root is compared as the sample writes it, so a root attribute that no instance owns tells two states apart.
    const root = project({ default: panel('  <p>row</p>'), loading: panel('  <p>row</p>').replace('class="panel"', 'class="panel" aria-busy="true"') });
    eq('UI-WEB-391 UI-WEB-396 the start tag of the root is compared as written: an attribute of the root that no declaration owns is a difference', `0 ${OK_CHECK}`, sum(await exec(root, 'check')));
  }

  // ---- UI-WEB-392: the line, its place, its order and its exit ----------------------------------------------------------------------------
  {
    // Three states, pairwise indistinct, are three lines; the line is at the start tag of the first element tagged with the element, even
    // when the sample opens with other lines; the order of the pairs is that of the states.
    const withComment = (text) => `<!-- a sample -->\n\n${text}`;
    const states = {
      default: withComment(panel('  <h2 class="panel__title" data-ds-text="title">One</h2>')),
      loading: withComment(panel('  <h2 class="panel__title" data-ds-text="title">Two</h2>')),
      empty: withComment(panel('  <h2 class="panel__title" data-ds-text="title"></h2>')),
    };
    const root = project(states);
    const lines = [IND('loading', 'default', 'loading', 3), IND('empty', 'default', 'empty', 3), IND('empty', 'loading', 'empty', 3)].sort();
    eq('UI-WEB-392 UI-WEB-390 three states that are pairwise indistinct print three lines, each at the start tag of the panel in the sample of the state named second, sorted with the findings', `1 ${lines.join('|')}`, sum(await exec(root, 'check')));
    check('UI-WEB-392 the finding is a failure: there is no OK line and the exit status is 1', !(await exec(root, 'check')).lines.some((l) => l.startsWith('ui-web-embed: OK')) && (await exec(root, 'check')).code === 1);
    // A fourth state that differs at an unowned place is in no pair.
    const four = project({ ...states, tall: withComment(panel('  <h2 class="panel__title" data-ds-text="title">One</h2>', 'panel panel-tall')) });
    eq('UI-WEB-390 a state that differs at a place no instance owns is in no pair with the other states', `1 ${lines.join('|')}`, sum(await exec(four, 'check')));
  }
  {
    // Two states that name one sample file are a pair of equal samples; the line is at that file, naming both states.
    const root = project({ default: panel('  <p>row</p>'), loading: panel('  <p>row</p>', 'panel panel-loading') });
    const pal = JSON.parse(read(root, `${DIR('panel')}/design/panel.json`));
    pal.states[1].sample = pal.states[0].sample;
    put(root, `${DIR('panel')}/design/panel.json`, pal);
    eq('UI-WEB-390 UI-WEB-392 two states that name one sample file are a pair of equal samples, reported at that file', `1 EMBED-STATE-INDISTINCT ${SAMPLE('panel', 'default')}:1 DS-PANEL default loading`, sum(await exec(root, 'check')));
  }
  {
    // The finding does not depend on an instance, and an instance of the pair leaves the counts as they were: the pair is in neither.
    const root = project(
      { default: panel('  <h2 class="panel__title" data-ds-text="title">One</h2>'), loading: panel('  <h2 class="panel__title" data-ds-text="title">Two</h2>') },
      { [PAGE]: '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-PANEL@1" class="panel" data-ds-state="loading">\n  <h2 class="panel__title">Two</h2>\n</section>\n</main>\n' },
    );
    eq('UI-WEB-392 an instance of either state is judged as ever and the pair is reported all the same, the instance in neither count', `1 ${IND('loading', 'default', 'loading')}`, sum(await exec(root, 'check')));
    eq('UI-WEB-394 the instance, which is not drift, is left, and the sample of the pair is not written', 'true', String(read(root, PAGE).includes('<h2 class="panel__title">Two</h2>')));
  }
  {
    // A debt-tagged instance is no excuse: the finding has no debt form, with or without --release.
    const root = project({ default: panel('  <h2 class="panel__title" data-ds-text="title">One</h2>'), loading: panel('  <h2 class="panel__title" data-ds-text="title">Two</h2>') });
    eq('UI-WEB-392 UI-WEB-393 --release changes nothing: the same line, no debt form', `1 ${IND('loading', 'default', 'loading')}`, sum(await exec(root, 'check', '--release')));
  }

  // ---- UI-WEB-390: a sample that cannot be a source is not judged --------------------------------------------------------------------------
  {
    const same = { default: panel('  <h2 class="panel__title" data-ds-text="title">One</h2>'), loading: panel('  <h2 class="panel__title" data-ds-text="title">Two</h2>') };
    eq('UI-WEB-390 a pair with a sample that holds no root of the element is not judged', `0 ${OK_CHECK}`, sum(await exec(project(same, { [SAMPLE('panel', 'loading')]: '<p>no root</p>\n' }), 'check')));
    // An embedded instance of an element whose own sample is missing makes the panel sample no source (UI-WEB-182).
    const through = { default: panel(`  ${box('One', 'A')}`), loading: panel(`  ${box('One', 'B')}`) };
    const viaBox = await exec(project(through, { [SAMPLE('box')]: '<p>no root</p>\n' }), 'check');
    eq('UI-WEB-390 a pair with a sample that embeds an element that is no source is not judged: only the findings of the instances in the samples stand', '1 2', `${viaBox.code} ${viaBox.lines.filter((l) => l.startsWith('EMBED-SOURCE-UNPARSABLE')).length}`);
    check('UI-WEB-390 and no pair of it is reported', !viaBox.lines.some((l) => l.startsWith('EMBED-STATE-INDISTINCT')));
  }

  // ---- UI-WEB-393: --only, --elements and --release narrow instances, never the pairs -----------------------------------------------------
  {
    const states = { default: panel('  <h2 class="panel__title" data-ds-text="title">One</h2>'), loading: panel('  <h2 class="panel__title" data-ds-text="title">Two</h2>') };
    const root = project(states);
    const line = IND('loading', 'default', 'loading');
    put(root, 'listed.txt', 'DS-BOX\n');
    eq('UI-WEB-393 UI-WEB-163 --elements of another element still judges the pair', `1 ${line}`, sum(await exec(root, 'check', '--elements', path.join(root, 'listed.txt'))));
    eq('UI-WEB-393 --only of another element and state still judges the pair', `1 ${line}`, sum(await exec(root, 'check', '--only', 'DS-BOX:default')));
    eq('UI-WEB-393 UI-WEB-394 refresh with --only of another element reports the pair as well', `1 ${line}`, sum(await exec(root, 'refresh', '--only', 'DS-BOX')));
    eq('UI-WEB-393 --only of an element the palette lacks is exit 2 as before', '2', String((await exec(root, 'check', '--only', 'DS-NONE')).code));
  }

  // ---- UI-WEB-394: refresh rewrites the instances and not the sample of the pair ------------------------------------------------------------
  {
    const states = { default: panel('  <h2 class="panel__title" data-ds-text="title">One</h2>'), loading: panel('  <h2 class="panel__title" data-ds-text="title">Two</h2>') };
    const stale = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label">OLD</span></div>\n</main>\n';
    const root = project(states, { [PAGE]: stale });
    const r = await exec(root, 'refresh');
    eq('UI-WEB-394 refresh exits 1 with the line of the pair, sorted with its other findings', `1 ${IND('loading', 'default', 'loading')}`, sum(r));
    check('UI-WEB-394 the instance of the page is still rewritten', read(root, PAGE).includes('<span class="box__label">Box</span>'));
    eq('UI-WEB-394 neither sample of the pair is written', `${states.default}|${states.loading}`, `${read(root, SAMPLE('panel', 'default'))}|${read(root, SAMPLE('panel', 'loading'))}`);
  }

  // ---- UI-WEB-390, UI-WEB-391, UI-WEB-384, UI-DSG-82: an owned `style` is an owned attribute like any other ---------------------------------
  {
    const props = { customProperties: ['--tone'] };
    const root = (style, cls = 'panel') => `<section data-ds="DS-PANEL@1" class="${cls}" style="${style}" data-ds-attr="style">\n  <p>row</p>\n</section>\n`;
    const only = project({ default: root('--tone: 1;'), loading: root('--tone: 2;') }, {}, props);
    eq('UI-WEB-390 UI-WEB-384 two states that differ only in an owned `style` value (the root declares it, the element lists the property) are reported', `1 ${IND('loading', 'default', 'loading')}`, sum(await exec(only, 'check')));
    eq('UI-WEB-394 UI-WEB-384 refresh reports it and writes neither sample', `1 ${IND('loading', 'default', 'loading')}`, sum(await exec(only, 'refresh')));
    const more = project({ default: root('--tone: 1;'), loading: root('--tone: 2;', 'panel panel-loading') }, {}, props);
    eq('UI-WEB-390 UI-WEB-391 a pair that differs in an owned `style` and in a class of the root is not reported', `0 ${OK_CHECK}`, sum(await exec(more, 'check')));
    // A `style` that the sample does not declare owned is part of the sample: a difference there is a change.
    const plain = (style) => `<section data-ds="DS-PANEL@1" class="panel" style="${style}">\n  <p>row</p>\n</section>\n`;
    const undeclared = project({ default: plain('--tone: 1;'), loading: plain('--tone: 2;') });
    eq('UI-DSG-82 UI-WEB-391 a `style` the sample does not declare owned is compared as written, so a pair that differs only there is not reported', `0 ${OK_CHECK}`, sum(await exec(undeclared, 'check')));
  }

  // ---- UI-DSG-80, UI-DSG-81, UI-DSG-71: the text the layer gives the Designer ---------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const section = style.slice(style.indexOf('<!-- id: embedded -->'));
    check('UI-DSG-80 the text tells to give every state, the base state included, a change of its own at a place no instance owns: a class of the root, a text no entry marks, the structure, an attribute that no `data-ds-attr` and no `ownedAttributes` declares', /every state of an element, the base state included/.test(section) && /a class of the root/.test(section) && /a text that no entry marks/.test(section) && /an attribute that no `data-ds-attr` and no `ownedAttributes` declares/.test(section));
    check('UI-DSG-80 it says that a text, the content of a slot that an instance can fill or an owned attribute that differs between two states is no such change', /A text, the content of a slot that an instance can fill or the value or presence of an owned attribute that differs between two states is no such change; the place of an owned attribute in the start tag is one/.test(section));
    check('UI-DSG-89 it says what `EMBED-STATE-INDISTINCT <file>:<line> <ID> <S1> <S2>` means, that it is printed with or without an instance, and that it fails `check` and `refresh`', section.includes('`EMBED-STATE-INDISTINCT <file>:<line> <ID> <S1> <S2>` means that the two named states differ only at places an instance owns') && /whether or not an instance names either state/.test(section) && /fails `check` and `refresh`/.test(section));
    check('UI-DSG-82 the text says that a difference in an owned `style` between two states is no change of their own, and that a `style` the sample does not declare owned is part of the sample', /an owned `style` is an owned attribute like any other/i.test(section) && /a `style` that the sample does not declare owned stays part of the sample/.test(section));
    check('UI-DSG-71 the text says that the change of a state meant for combinations is at a place no instance owns', /only by its own change, at a place no instance owns/.test(section));
    check('UI-DSG-81 the text says to clear the finding by editing the sample of the state named second at a place no instance owns, or removing a state that stands for no visible difference', /editing the sample of the state named second/.test(section) && /removing a state that stands for no visible difference/.test(section));
    check('UI-DSG-81 it says that where the attribute is a real look of the state, the finding is cleared by no longer declaring it owned', /where the attribute is a real look of the state, by no longer declaring it owned \(take its name out of `data-ds-attr` in the samples and out of `ownedAttributes`\)/.test(section));
    check('UI-DSG-81 it says that changing a default text, the default content of a slot that an instance can fill or an owned value clears nothing, and that `refresh` never writes a sample for the finding', /changing the default text, the default content of a slot that an instance can fill or the value of an owned attribute clears nothing/.test(section) && /`refresh` never writes a sample for it/.test(section));
    check('UI-DSG-81 it says the finding is judged for every state sample on every run whatever `--elements`, `--only` and `--release` select, and that two states that name one sample file are a pair', /whatever `--elements`, `--only` and `--release` select/.test(section) && /name one sample file are always a pair/.test(section));
  }

  finish('ui-web-embed states indistinct on an instance (the pairs of states that differ only at places an instance owns, the line, the exit, --only/--elements/--release, refresh writes no sample, the text the Designer reads)');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
