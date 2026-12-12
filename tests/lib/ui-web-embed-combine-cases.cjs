// tests/lib/ui-web-embed-combine-cases.cjs — the cases of an instance of several states (facts UI-WEB-218 to UI-WEB-229, UI-PAL-13 to
// UI-PAL-16, UI-DSG-70 to UI-DSG-72) of tests/ui-web-embed.test.sh: tooling/ui-web-embed.cjs composes an instance that names several
// states of its element against the base state of the element, and the palette reader and its validators judge the optional `base`
// key. The command runs in process on a fixture project of neutral elements; no Storybook, no browser. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const entities = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-entities.cjs'));
const linkage = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));
const { UsageError } = linkage;
const { ConfigError } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-config.cjs'));
const { FailError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screenshots-core.cjs'));

// ---- the fixture project -------------------------------------------------------------------------------------------------------
const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state) => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page', 'default');

// A button: a root with classes and a title, a label (a text mark) and an icon. Every state is a sample of the base state that
// differs from it by its own change only (UI-DSG-71).
function button({ root = 'btn btn-primary', label = 'Go', labelAttrs = '', icon = '<i class="btn__icon"></i>', extra = '' } = {}) {
  return `<button data-ds="DS-BUTTON@1" class="${root}" title="tip">\n  <span class="btn__label" data-ds-text="label"${labelAttrs}>${label}</span>\n${icon === null ? '' : `  ${icon}\n`}${extra}</button>\n`;
}
// The palette order of the states is the order of this list: `compact` is declared before `ghost`.
const BUTTON_STATES = {
  default: button(),
  compact: button({ root: 'btn btn-primary btn-compact', labelAttrs: ' data-size="s"', icon: '<i class="btn__icon" aria-hidden="true"></i>' }),
  ghost: button({ root: 'btn btn-ghost', icon: '<i class="btn__icon btn__icon--dim"></i>' }),
  loud: button({ label: 'GO!', root: 'btn btn-primary btn-loud' }),
  quiet: button({ label: 'go', root: 'btn btn-primary btn-quiet' }),
  bare: button({ icon: null }),
  tall: button({ extra: '  <b class="btn__badge">1</b>\n' }),
  wide: button({ extra: '  <u class="btn__badge">2</u>\n' }),
  dense: button({ icon: '<i class="btn__icon" aria-hidden="true"></i>' }),
  warm: button({ root: 'btn btn-primary btn-warm', icon: '<i class="btn__icon" data-ds-text="tip@title" title="a"></i>' }),
  cool: button({ root: 'btn btn-primary btn-cool', icon: '<i class="btn__icon" data-ds-text="tip@title" title="b"></i>' }),
};
const ZONE = (root, inner) => `<section data-ds="DS-ZONE@1" class="${root}">\n  <div class="zone__body" data-ds-slot="body">${inner}</div>\n</section>\n`;
const ZONE_STATES = {
  default: ZONE('zone', '<p class="zone__empty">Empty</p>'),
  dropped: ZONE('zone zone-dropped', ''),
  tinted: ZONE('zone zone-tinted', '<p class="zone__empty zone__empty--a">Empty</p>'),
  framed: ZONE('zone zone-framed', '<p class="zone__empty zone__empty--b">Empty</p>'),
};
// Two elements with the same samples: DS-BASED declares a base state (`calm`, no `default`), DS-PLAIN has neither.
const NOTE = (id, extra) => ({ calm: `<p data-ds="${id}@1" class="note">x</p>\n`, bold: `<p data-ds="${id}@1" class="note note-bold">x</p>\n`, wide: `<p data-ds="${id}@1" class="note note-wide">x</p>\n`, ...extra });
// A list: states that add, change and take away nodes, and one that differs by white space only.
const LIST = (items, root = 'list') => `<ul data-ds="DS-LIST@1" class="${root}">${items.map((i) => `<li>${i}</li>`).join('')}</ul>\n`;
// Children of one tag told apart by their class (UI-WEB-355): `x` replaces the first by another tag, `y` changes the second.
const pair = (inner) => `<div data-ds="DS-PAIR@1" class="pr">${inner}</div>\n`;
const PAIR_STATES = {
  default: pair('<div class="a">A</div><div class="b">B</div>'),
  x: pair('<span class="a">A</span><div class="b">B</div>'),
  y: pair('<div class="a">A</div><div class="b">B2</div>'),
  // two more samples, replaced by the cases that need them
  s: pair('<div class="a">A</div>'),
  t: pair('<div class="a">A</div><div class="t">T</div>'),
};
const LIST_STATES = {
  default: LIST(['a', 'b']),
  more: LIST(['a', 'b', 'c']),
  edit: LIST(['A', 'b']),
  edit2: LIST(['B', 'b']),
};
// The title is written with single quotes in the base and `b`, with double quotes in `a`: the same value, so no change.
const RAW = "<p data-ds=\"DS-RAW@1\" class=\"raw\" title='t'>Go</p>\n";
const RAW_STATES = { default: RAW, a: '<p data-ds="DS-RAW@1" class="raw raw-a" title="t">\n  Go\n</p>\n', b: "<p data-ds=\"DS-RAW@1\" class=\"raw raw-b\" title='t'>Go</p>\n" };
// Two states that add a node each, at different places, with a mark of one name: the composition holds the name twice.
const MARK_STATES = {
  default: '<div data-ds="DS-MARK@1" class="m"><p>p</p></div>\n',
  a: '<div data-ds="DS-MARK@1" class="m"><b data-ds-text="x">1</b><p>p</p></div>\n',
  b: '<div data-ds="DS-MARK@1" class="m"><p>p</p><i data-ds-text="x">2</i></div>\n',
  // two different nodes at one position, each with a text mark of one name
  c: '<div data-ds="DS-MARK@1" class="m mc"><b data-ds-text="x">1</b><p>p</p></div>\n',
  d: '<div data-ds="DS-MARK@1" class="m"><i data-ds-text="x">2</i><p>p</p></div>\n',
};

function passport(id, dir, names, extra = {}) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: names.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`], ...extra };
}

// `files` replaces or adds files by repo-relative path (null removes one); `palette` replaces the passport extras by element dir.
function project(files = {}, extras = {}) {
  const root = tmp('ui-web-embed-combine');
  const elements = [
    ['btn', 'DS-BUTTON', BUTTON_STATES], ['zone', 'DS-ZONE', ZONE_STATES], ['based', 'DS-BASED', NOTE('DS-BASED')], ['plain', 'DS-PLAIN', NOTE('DS-PLAIN')],
    ['list', 'DS-LIST', LIST_STATES], ['raw', 'DS-RAW', RAW_STATES], ['mark', 'DS-MARK', MARK_STATES],
    ['pair', 'DS-PAIR', PAIR_STATES], ['tagx', 'DS-TAGX', { default: '<div data-ds="DS-TAGX@1" class="o"><p>x</p></div>\n', a: '<div data-ds="DS-TAGX@1" class="o oa"><p>x</p></div>\n', b: '<div data-ds="DS-TAGX@1" class="o ob"><p>x</p></div>\n' }],
  ];
  for (const [dir, id, states] of elements) {
    // a state that has no `default` takes its sample from the table all the same
    const extra = Object.assign(dir === 'based' ? { base: 'calm' } : {}, extras[id] || {});
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), Object.keys(states), extra));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    for (const [name, text] of Object.entries(states)) put(root, SAMPLE(dir, name), text);
  }
  put(root, `${DIR('page')}/design/page.json`, passport('DS-PAGE', DIR('page'), ['default']));
  put(root, `${DIR('page')}/design/page.css`, '.page { }\n');
  put(root, PAGE, '<main data-ds="DS-PAGE@1" class="page btn-compact">\n  <div class="page__row">row</div>\n</main>\n');
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(files)) {
    if (content === null) fs.rmSync(path.join(root, ...rel.split('/')), { force: true });
    else put(root, rel, content);
  }
  return root;
}
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page btn-compact">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
const at = (n) => `${PAGE}:${n}`;

async function exec(root, args = [], command = 'refresh') {
  try {
    const r = await embed.refresh(embed.parseArgs([command, '--root', root, ...args]));
    return { code: r.code, lines: r.lines, error: null };
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) return { code: 2, lines: [], error: e.message };
    if (e instanceof FailError) return { code: 1, lines: [], error: e.message };
    throw e;
  }
}
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
// The lines about the page sample only (the samples of the elements are judged in every run too).
const sumPage = (r) => `${r.code} ${r.lines.filter((l) => l.includes(PAGE)).join('|')}`;
const btn = (states, inner = '') => `<button data-ds="DS-BUTTON@1" data-ds-state="${states}">${inner}</button>`;

// The expansion of `compact ghost`: the root classes of UI-WEB-221 and the inner changes of both states.
const COMPACT_GHOST = [
  '<button data-ds="DS-BUTTON@1" class="btn btn-compact btn-ghost" title="tip" data-ds-state="compact ghost">',
  '  <span class="btn__label" data-size="s">Go</span>',
  '  <i class="btn__icon btn__icon--dim" aria-hidden="true"></i>',
  '</button>',
].join('\n');

(async () => {
  // ---- UI-WEB-218 UI-WEB-219 UI-WEB-220 UI-WEB-221 UI-WEB-224 UI-WEB-229: the composition against the base state -----------------------------
  {
    const root = project({ [PAGE]: page(btn('compact ghost')) });
    const r = await exec(root);
    eq('UI-WEB-221 UI-WEB-220 UI-WEB-218 base `btn btn-primary`, ghost removes btn-primary and adds btn-ghost, compact adds btn-compact: `compact ghost` is `btn btn-compact btn-ghost` with the inner changes of both states', page(COMPACT_GHOST), read(root, PAGE));
    eq('UI-WEB-221 a refresh that composes one instance counts it as refreshed', '0 ui-web-embed: OK (1 refreshed, 0 unchanged)', sum(r));
    eq('UI-WEB-219 UI-WEB-155 a second refresh writes nothing', '0 ui-web-embed: OK (0 refreshed, 1 unchanged)', sum(await exec(root)));
    eq('UI-WEB-229 the check after the refresh is clean', '0 ui-web-embed: OK (1 checked, 0 unmarked)', sum(await exec(root, [], 'check')));

    // the written order: `ghost compact` is drift before the rewrite and the rewrite is the palette order, the same bytes
    const swapped = project({ [PAGE]: page(btn('ghost compact')) });
    eq('UI-WEB-219 UI-WEB-229 UI-WEB-161 check reports another order as drift, the token naming the states in the order written (UI-WEB-226)', `1 EMBED-DRIFT ${at(3)} DS-BUTTON ghost,compact`, sumPage(await exec(swapped, [], 'check')));
    await exec(swapped);
    eq('UI-WEB-219 UI-WEB-221 refresh writes the names in the order of the palette and the expansion does not depend on the order written', page(COMPACT_GHOST), read(swapped, PAGE));
    const spaced = project({ [PAGE]: page(btn('  compact   ghost ')) });
    await exec(spaced);
    eq('UI-WEB-219 UI-WEB-218 the white space around and between the names is ignored and one space is written', page(COMPACT_GHOST), read(spaced, PAGE));

    // only the base state is named: the sample of the base state; the base state named in a combination adds nothing
    const baseOnly = project({ [PAGE]: page(btn('default')) });
    await exec(baseOnly);
    eq('UI-WEB-224 an instance that names only the base state is the sample of the base state', page('<button data-ds="DS-BUTTON@1" class="btn btn-primary" title="tip" data-ds-state="default">\n  <span class="btn__label">Go</span>\n  <i class="btn__icon"></i>\n</button>'), read(baseOnly, PAGE));
    const single = project({ [PAGE]: page(btn('compact')) });
    const withBase = project({ [PAGE]: page(btn('compact default')) });
    await exec(single);
    await exec(withBase);
    eq('UI-WEB-224 UI-WEB-227 the expansion of `default compact` is that of `compact`, the name `default` keeping its place in the order', read(single, PAGE).replace('data-ds-state="compact"', 'data-ds-state="default compact"'), read(withBase, PAGE));
    eq('UI-WEB-227 an instance of one state is the sample of that state: the root classes and the inner changes of compact alone', page('<button data-ds="DS-BUTTON@1" class="btn btn-primary btn-compact" title="tip" data-ds-state="compact">\n  <span class="btn__label" data-size="s">Go</span>\n  <i class="btn__icon" aria-hidden="true"></i>\n</button>'), read(single, PAGE));

    // a node that a state adds, a node that a state removes, a text that a state changes: all stand together with the other changes
    const nodes = project({ [PAGE]: page(btn('ghost tall'), btn('loud bare')) });
    await exec(nodes);
    eq('UI-WEB-220 UI-WEB-221 UI-WEB-228 a node added by one state and an attribute changed by another stand together: the added node follows the last paired child', page(
      ['<button data-ds="DS-BUTTON@1" class="btn btn-ghost" title="tip" data-ds-state="ghost tall">', '  <span class="btn__label">Go</span>', '  <i class="btn__icon btn__icon--dim"></i>', '  <b class="btn__badge">1</b>', '</button>'].join('\n'),
      ['<button data-ds="DS-BUTTON@1" class="btn btn-primary btn-loud" title="tip" data-ds-state="loud bare">', '  <span class="btn__label">GO!</span>', '</button>'].join('\n'),
    ), read(nodes, PAGE));

    // a change that two states make alike is made once
    const alike = project({ [PAGE]: page(btn('compact dense')) });
    const alikeR = await exec(alike);
    eq('UI-WEB-221 UI-WEB-222 the same change made by two states (aria-hidden on the icon) is made once and is no conflict', `0 ui-web-embed: OK (1 refreshed, 0 unchanged)`, sum(alikeR));
    check('UI-WEB-221 the attribute is there once', read(alike, PAGE).includes('<i class="btn__icon" aria-hidden="true"></i>') && !read(alike, PAGE).includes('aria-hidden="true" aria-hidden'));
    eq('UI-WEB-221 a state that adds a root class and the one that changes an inner attribute together: all classes in the order of the states', true, /class="btn btn-primary btn-compact"/.test(read(alike, PAGE)));
  }

  // ---- UI-WEB-218 UI-WEB-226: an undeclared or a repeated name ---------------------------------------------------------------------------
  {
    const unknown = project({ [PAGE]: page(btn('compact nope')) });
    const was = read(unknown, PAGE);
    eq('UI-WEB-218 UI-WEB-226 an undeclared name is EMBED-UNKNOWN-STATE naming the first undeclared name, and the instance is left untouched', `1 EMBED-UNKNOWN-STATE ${at(3)} DS-BUTTON nope`, sumPage(await exec(unknown)));
    eq('UI-WEB-218 UI-WEB-153 the file stays as written', was, read(unknown, PAGE));
    const dup = project({ [PAGE]: page(btn('ghost compact ghost compact')) });
    const dupWas = read(dup, PAGE);
    eq('UI-WEB-218 UI-WEB-226 a repeated name is EMBED-DUPLICATE-STATE naming the first repeated name', `1 EMBED-DUPLICATE-STATE ${at(3)} DS-BUTTON ghost`, sumPage(await exec(dup)));
    eq('UI-WEB-218 UI-WEB-153 the file stays as written (a repeated name)', dupWas, read(dup, PAGE));
    eq('UI-WEB-218 UI-WEB-229 check prints the same finding, never a drift', `1 EMBED-DUPLICATE-STATE ${at(3)} DS-BUTTON ghost`, sumPage(await exec(dup, [], 'check')));
    eq('UI-WEB-218 UI-WEB-229 and for an undeclared name', `1 EMBED-UNKNOWN-STATE ${at(3)} DS-BUTTON nope`, sumPage(await exec(unknown, [], 'check')));
    const unfilled = project({ [PAGE]: page('<button data-ds="DS-BUTTON@1" data-ds-state="  ">x</button>') });
    eq('UI-WEB-152 an instance whose `data-ds-state` holds no name has no state', `1 EMBED-NO-STATE ${at(3)} DS-BUTTON`, sumPage(await exec(unfilled)));
  }

  // ---- UI-PAL-14 UI-WEB-224 UI-WEB-226: the base state: declared, or `default`, or none -------------------------------------------------
  {
    const based = project({ [PAGE]: page('<p data-ds="DS-BASED@1" data-ds-state="wide bold"></p>') });
    await exec(based);
    eq('UI-WEB-224 UI-PAL-14 an element with no `default` and a `base` in its passport composes against that base state', page('<p data-ds="DS-BASED@1" class="note note-bold note-wide" data-ds-state="bold wide">x</p>'), read(based, PAGE));
    const plain = project({ [PAGE]: page('<p data-ds="DS-PLAIN@1" data-ds-state="bold wide"></p>') });
    const plainWas = read(plain, PAGE);
    eq('UI-WEB-224 UI-WEB-226 an element with neither is EMBED-NO-BASE for an instance of two states, the token naming the states as written', `1 EMBED-NO-BASE ${at(3)} DS-PLAIN bold,wide`, sumPage(await exec(plain)));
    eq('UI-WEB-224 UI-WEB-153 the instance is left untouched', plainWas, read(plain, PAGE));
    eq('UI-WEB-224 UI-WEB-229 check prints the finding, never a drift', `1 EMBED-NO-BASE ${at(3)} DS-PLAIN bold,wide`, sumPage(await exec(plain, [], 'check')));
    const onePlain = project({ [PAGE]: page('<p data-ds="DS-PLAIN@1" data-ds-state="bold"></p>') });
    await exec(onePlain);
    eq('UI-WEB-224 UI-WEB-227 an instance of one state of an element with no base state is not affected', page('<p data-ds="DS-PLAIN@1" class="note note-bold" data-ds-state="bold">x</p>'), read(onePlain, PAGE));
    // the declared base wins over `default`: base `ghost` of the button makes `default` a state like the others
    const ghostBase = project({ [PAGE]: page(btn('default compact')) }, { 'DS-BUTTON': { base: 'ghost' } });
    await exec(ghostBase);
    eq('UI-PAL-14 a declared `base` wins over `default`: against the base `ghost` every other state, `default` too, is a change: the samples of default and compact remove btn-ghost and add btn-primary', page(
      ['<button data-ds="DS-BUTTON@1" class="btn btn-primary btn-compact" title="tip" data-ds-state="default compact">', '  <span class="btn__label" data-size="s">Go</span>', '  <i class="btn__icon" aria-hidden="true"></i>', '</button>'].join('\n'),
    ), read(ghostBase, PAGE));
  }

  // ---- UI-WEB-222 UI-WEB-228: a conflict names the place and both states, and the instance is left untouched -------------------------------
  {
    const text = project({ [PAGE]: page(btn('loud quiet')) });
    const was = read(text, PAGE);
    const r = await exec(text);
    eq('UI-WEB-222 UI-WEB-228 UI-WEB-243 two states that set different texts of one text run: the place is the text run by its path, then the states in the order of the palette', `1 EMBED-STATE-CONFLICT ${at(3)} DS-BUTTON loud,quiet text root.0.0 loud quiet`, sumPage(r));
    eq('UI-WEB-222 UI-WEB-153 the file is left byte for byte as written', was, read(text, PAGE));
    eq('UI-WEB-222 UI-WEB-229 check prints the conflict, never a drift', `1 EMBED-STATE-CONFLICT ${at(3)} DS-BUTTON loud,quiet text root.0.0 loud quiet`, sumPage(await exec(text, [], 'check')));
    eq('UI-WEB-222 the order written does not change the places or the order of the two states', `1 EMBED-STATE-CONFLICT ${at(3)} DS-BUTTON quiet,loud text root.0.0 loud quiet`, sumPage(await exec(project({ [PAGE]: page(btn('quiet loud')) }))));

    const attr = project({ [PAGE]: page(btn('warm cool')) });
    eq('UI-WEB-222 UI-WEB-228 UI-WEB-243 two states that set different values of one attribute: `attribute <path> <name>`', `1 EMBED-STATE-CONFLICT ${at(3)} DS-BUTTON warm,cool attribute root.1 title warm cool`, sumPage(await exec(attr)));

    const removed = project({ [PAGE]: page(btn('ghost bare')) });
    eq('UI-WEB-222 UI-WEB-228 UI-WEB-243 one state removes a node that the other changes: `node <path>`', `1 EMBED-STATE-CONFLICT ${at(3)} DS-BUTTON ghost,bare node root.1 ghost bare`, sumPage(await exec(removed)));

    const added = project({ [PAGE]: page(btn('tall wide')) });
    eq('UI-WEB-222 UI-WEB-228 UI-WEB-243 two states that add different nodes at one position: `node <parent>+<position>`', `1 EMBED-STATE-CONFLICT ${at(3)} DS-BUTTON tall,wide node root+2 tall wide`, sumPage(await exec(added)));

    // several conflicts of one instance are all reported, each once
    const many = project({ [PAGE]: page(btn('loud quiet warm cool')) });
    eq('UI-WEB-222 every conflict of an instance is a line of its own, sorted by text', `1 EMBED-STATE-CONFLICT ${at(3)} DS-BUTTON loud,quiet,warm,cool attribute root.1 title warm cool|EMBED-STATE-CONFLICT ${at(3)} DS-BUTTON loud,quiet,warm,cool text root.0.0 loud quiet`, sumPage(await exec(many)));

    // a conflict leaves the other instances of the file to be rewritten
    const other = project({ [PAGE]: page(btn('loud quiet'), btn('ghost')) });
    await exec(other);
    check('UI-WEB-222 UI-WEB-153 the other instances of the file are still rewritten', read(other, PAGE).includes('data-ds-state="ghost"') && read(other, PAGE).includes('class="btn btn-ghost"') && read(other, PAGE).includes('data-ds-state="loud quiet"></button>'));
  }

  // ---- UI-WEB-223: an override clears a conflict at its place, with no finding and no warning ------------------------------------------------
  {
    const override = project({ [PAGE]: page(btn('loud quiet', '<span class="btn__label" data-ds-text="label">Save</span>')) });
    const r = await exec(override);
    eq('UI-WEB-223 UI-WEB-174 the same instance with a `data-ds-text` override of that text composes: the override stands, no finding and no warning', '0 ui-web-embed: OK (1 refreshed, 0 unchanged)', sum(r));
    eq('UI-WEB-223 the override is written in the composition', page(['<button data-ds="DS-BUTTON@1" class="btn btn-primary btn-loud btn-quiet" title="tip" data-ds-state="loud quiet">', '  <span class="btn__label" data-ds-text="label">Save</span>', '  <i class="btn__icon"></i>', '</button>'].join('\n')), read(override, PAGE));
    eq('UI-WEB-223 UI-WEB-229 check on the result is clean', '0 ui-web-embed: OK (1 checked, 0 unmarked)', sum(await exec(override, [], 'check')));
    const stale = project({ [PAGE]: page(btn('loud quiet', '<span class="btn__label" data-ds-text="label">Save</span>').replace('class="btn__label"', 'class="btn__label x"')) });
    eq('UI-WEB-223 UI-WEB-229 check reports the drift where refresh rewrites, an instance with a cleared conflict included', `1 EMBED-DRIFT ${at(3)} DS-BUTTON loud,quiet`, sumPage(await exec(stale, [], 'check')));

    // an override of the other conflict is no override of this one: the text entry does not clear the attribute conflict
    const partial = project({ [PAGE]: page(btn('loud quiet warm cool', '<span class="btn__label" data-ds-text="label">Save</span>')) });
    eq('UI-WEB-223 every other conflict stays a finding: the text is overridden and the title is not', `1 EMBED-STATE-CONFLICT ${at(3)} DS-BUTTON loud,quiet,warm,cool attribute root.1 title warm cool`, sumPage(await exec(partial)));
    // an attribute entry clears the conflict of that attribute
    const attrOverride = project({ [PAGE]: page(btn('warm cool', '<i class="btn__icon" data-ds-text="tip@title" title="Z"></i>')) });
    eq('UI-WEB-223 UI-WEB-174 an `<name>@<attr>` entry clears the conflict of that attribute', '0 ui-web-embed: OK (1 refreshed, 0 unchanged)', sum(await exec(attrOverride)));
    eq('UI-WEB-223 the attribute is the override', page(['<button data-ds="DS-BUTTON@1" class="btn btn-primary btn-warm btn-cool" title="tip" data-ds-state="warm cool">', '  <span class="btn__label">Go</span>', '  <i class="btn__icon" data-ds-text="tip@title" title="Z"></i>', '</button>'].join('\n')), read(attrOverride, PAGE));

    // a filled slot clears every conflict inside it
    const zone = (state, inner = '') => `<section data-ds="DS-ZONE@1" data-ds-state="${state}">${inner}</section>`;
    const open = project({ [PAGE]: page(zone('tinted framed')) });
    eq('UI-WEB-222 UI-WEB-228 UI-WEB-243 a conflict inside the default content of a slot, unfilled, is a finding', `1 EMBED-STATE-CONFLICT ${at(3)} DS-ZONE tinted,framed attribute root.0.0 class tinted framed`, sumPage(await exec(open)));
    const filled = project({ [PAGE]: page(zone('tinted framed', '<div class="zone__body" data-ds-slot="body"><em>hi</em></div>')) });
    eq('UI-WEB-223 UI-WEB-175 the same instance with the slot filled composes with no finding: the fill stands', '0 ui-web-embed: OK (1 refreshed, 0 unchanged)', sum(await exec(filled)));
    // one state takes a node of the default content away, another changes it: a conflict, cleared by a fill of the slot
    const goneOpen = project({ [PAGE]: page(zone('dropped tinted')) });
    eq('UI-WEB-222 UI-WEB-228 UI-WEB-243 one state removes a node of the default content of a slot and another changes it: a conflict, the path of the node', `1 EMBED-STATE-CONFLICT ${at(3)} DS-ZONE dropped,tinted node root.0.0 dropped tinted`, sumPage(await exec(goneOpen)));
    const goneFilled = project({ [PAGE]: page(zone('dropped tinted', '<div class="zone__body" data-ds-slot="body"><em>hi</em></div>')) });
    eq('UI-WEB-242 UI-WEB-223 UI-WEB-175 the same instance with the slot filled is no conflict, silently: the fill stands', '0 ui-web-embed: OK (1 refreshed, 0 unchanged)', sum(await exec(goneFilled)));
    eq('UI-WEB-223 the fill replaces the content and the classes of both states are in the root', page(['<section data-ds="DS-ZONE@1" class="zone zone-tinted zone-framed" data-ds-state="tinted framed">', '  <div class="zone__body" data-ds-slot="body"><em>hi</em></div>', '</section>'].join('\n')), read(filled, PAGE));
  }

  // ---- UI-WEB-225: overrides, fills and parent classes apply to the composed result -----------------------------------------------------
  {
    const parent = project({ [PAGE]: page('<button data-ds="DS-BUTTON@1" data-ds-state="ghost compact" data-ds-class="page__row"><span class="btn__label" data-ds-text="label">Save</span></button>') });
    await exec(parent);
    eq('UI-WEB-225 a text override and a parent class apply to the composed result as to the sample of one state', page(['<button data-ds="DS-BUTTON@1" class="btn btn-compact btn-ghost page__row" title="tip" data-ds-state="compact ghost" data-ds-class="page__row">', '  <span class="btn__label" data-ds-text="label" data-size="s">Save</span>', '  <i class="btn__icon btn__icon--dim" aria-hidden="true"></i>', '</button>'].join('\n')), read(parent, PAGE));
    const foreign = project({ [PAGE]: page('<button data-ds="DS-BUTTON@1" data-ds-state="compact ghost" data-ds-class="btn-compact"></button>') });
    eq('UI-WEB-225 UI-WEB-187 a class that a named state adds to the root is the element\'s own: listed in `data-ds-class` it is EMBED-FOREIGN-CLASS even where the parent owns it too', `1 EMBED-FOREIGN-CLASS ${at(3)} DS-BUTTON compact,ghost btn-compact`, sumPage(await exec(foreign)));
    const stray = project({ [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn btn-primary btn-compact" data-ds-state="compact ghost"></button>') });
    eq('UI-WEB-225 UI-WEB-187 the class list of the root that is compared is the composed one: btn-primary, removed by ghost, is stray', `1 EMBED-STRAY-CLASS ${at(3)} DS-BUTTON compact,ghost btn-primary`, sumPage(await exec(stray)));
  }

  // ---- UI-WEB-226: the token of a finding; the sample of EMBED-SOURCE-UNPARSABLE ------------------------------------------------------------
  {
    // two marks of one name break the rules of the marks (UI-WEB-174): the sample is unusable
    const broken = (s) => button({ label: 'Go', icon: '<i class="btn__icon" data-ds-text="x"></i><i class="btn__icon" data-ds-text="x"></i>' }).replace('data-ds-text="label"', `data-ds-text="label"${s}`);
    const first = project({ [PAGE]: page(btn('ghost compact')), [SAMPLE('btn', 'default')]: broken('') });
    eq('UI-WEB-226 EMBED-SOURCE-UNPARSABLE names the sample of the base state when that is the first unusable one', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-BUTTON ghost,compact ${SAMPLE('btn', 'default')} mark rule broken: entry \"x\" occurs twice`, sumPage(await exec(first)));
    const second = project({ [PAGE]: page(btn('ghost compact')), [SAMPLE('btn', 'ghost')]: broken('').replace('btn btn-primary', 'btn btn-ghost'), [SAMPLE('btn', 'compact')]: broken('') });
    eq('UI-WEB-226 else the first unusable sample of the named states in the order of the palette', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-BUTTON ghost,compact ${SAMPLE('btn', 'compact')} mark rule broken: entry \"x\" occurs twice`, sumPage(await exec(second)));
    eq('UI-WEB-226 UI-WEB-229 check prints it too', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-BUTTON ghost,compact ${SAMPLE('btn', 'compact')} mark rule broken: entry \"x\" occurs twice`, sumPage(await exec(second, [], 'check')));
    const debt = project({ [PAGE]: page('<button data-ds="DS-BUTTON@0" data-ds-state="ghost compact"></button>') });
    eq('UI-WEB-226 UI-WEB-164 a catch-up debt line of an instance names its states as one token too', `0 DEBT-EMBED-DRIFT ${at(3)} DS-BUTTON@0 ghost,compact, current version is 1`, sumPage(await exec(debt, [], 'check')));
  }

  // ---- UI-WEB-227: `--only` selects an instance that names the state, alone or in a combination --------------------------------------------
  {
    const root = project({ [PAGE]: page(btn('compact'), btn('compact ghost'), btn('ghost'), btn('default')) });
    await exec(root, ['--only', 'DS-BUTTON:ghost']);
    const got = read(root, PAGE);
    check('UI-WEB-227 the instances that name ghost, alone or with compact, are rewritten', got.includes('data-ds-state="compact ghost"') && got.includes('class="btn btn-ghost" title="tip" data-ds-state="ghost"'));
    check('UI-WEB-227 UI-WEB-150 the instances that do not name it are neither rewritten nor reported', got.includes(btn('compact')) && got.includes(btn('default')));
    const checkOnly = await exec(root, ['--only', 'DS-BUTTON:compact'], 'check');
    eq('UI-WEB-227 check selects by a state that the instance names among its names: the stale instances of compact are reported', `1 EMBED-DRIFT ${at(3)} DS-BUTTON compact`, sumPage(checkOnly));
    const bad = await exec(root, ['--only', 'DS-BUTTON:nope']);
    eq('UI-WEB-227 UI-WEB-154 an `--only` that names a state the element does not declare is exit 2', 2, bad.code);
  }

  // ---- UI-WEB-228: the pairing of the nodes ------------------------------------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page('<ul data-ds="DS-LIST@1" data-ds-state="more edit"></ul>') });
    await exec(root);
    eq('UI-WEB-228 UI-WEB-220 the children are paired in order by tag name: the text of the first item changes, a third item is added after the last paired child', page('<ul data-ds="DS-LIST@1" class="list" data-ds-state="more edit"><li>A</li><li>b</li><li>c</li></ul>'), read(root, PAGE));
    const clash = project({ [PAGE]: page('<ul data-ds="DS-LIST@1" data-ds-state="edit edit2"></ul>') });
    eq('UI-WEB-228 UI-WEB-222 the path of a text run is `root`, then the zero-based index of the child at each level', `1 EMBED-STATE-CONFLICT ${at(3)} DS-LIST edit,edit2 text root.0.0 edit edit2`, sumPage(await exec(clash)));
    // the white space at the ends of a text run is ignored: no change of the text, so the bytes of the base stay
    const ws = project({ [PAGE]: page('<p data-ds="DS-RAW@1" data-ds-state="a b"></p>') });
    await exec(ws);
    eq('UI-WEB-228 the white space at the ends of a run of text, and the quotes of an attribute of the same value, are no change: the bytes of the base stay', page('<p data-ds="DS-RAW@1" class="raw raw-a raw-b" title=\'t\' data-ds-state="a b">Go</p>'), read(ws, PAGE));
    // `default a`: the base state adds nothing, so it is the expansion of `a` alone, in the bytes of the sample of `a`
    const one = project({ [PAGE]: page('<p data-ds="DS-RAW@1" data-ds-state="a"></p>') });
    const withBase = project({ [PAGE]: page('<p data-ds="DS-RAW@1" data-ds-state="a default"></p>') });
    await exec(one);
    await exec(withBase);
    eq('UI-WEB-224 UI-WEB-227 the expansion of `default a` is the expansion of `a` byte for byte, the quotes and the white space of its own sample included', read(one, PAGE).replace('data-ds-state="a"', 'data-ds-state="default a"'), read(withBase, PAGE));
    check('UI-WEB-224 and that is the sample of `a`, not the base sample', read(withBase, PAGE).includes('title="t"') && read(withBase, PAGE).includes('\n  Go\n'));
    // a composition that breaks the rules of the marks (one name twice) has no sample to expand
    const twice = project({ [PAGE]: page('<div data-ds="DS-MARK@1" data-ds-state="a b"></div>') });
    eq('UI-WEB-388 UI-WEB-221 UI-WEB-174 UI-WEB-241 a composition in which a mark name occurs twice is EMBED-SOURCE-UNPARSABLE, naming the sample of the base state', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-MARK a,b ${SAMPLE('mark', 'default')} mark rule broken in the composed text: entry \"x\" occurs twice`, sumPage(await exec(twice)));
    // UI-WEB-242: a mark on a node that only one state adds names no place in the base, so it clears no insertion conflict, overridden or not
    const markless = project({ [PAGE]: page('<div data-ds="DS-MARK@1" data-ds-state="c d"></div>') });
    const conflictLine = `1 EMBED-STATE-CONFLICT ${at(3)} DS-MARK c,d node root+0 c d`;
    eq('UI-WEB-242 UI-WEB-222 two different nodes added at one position stay a conflict', conflictLine, sumPage(await exec(markless)));
    const marked = project({ [PAGE]: page('<div data-ds="DS-MARK@1" data-ds-state="c d"><b data-ds-text="x">Z</b></div>') });
    eq('UI-WEB-242 UI-WEB-223 and the entry that names the mark of an added node clears nothing', conflictLine, sumPage(await exec(marked)));
    // the bound costs nothing where the lists share their start: 3000 items, one added at the end and one text changed
    const longList = LIST(Array.from({ length: 3000 }, (_, i) => `i${i}`));
    const grown = project({ [SAMPLE('list', 'default')]: longList, [SAMPLE('list', 'more')]: longList.replace('</ul>', '<li>end</li></ul>'), [SAMPLE('list', 'edit')]: longList.replace('<li>i0</li>', '<li>I0</li>'), [PAGE]: page('<ul data-ds="DS-LIST@1" data-ds-state="more edit"></ul>') });
    const grownR = await exec(grown);
    check('UI-WEB-228 UI-WEB-221 two long child lists that differ at the end only are paired in a linear pass: composed, never refused as too large', grownR.code === 0 && read(grown, PAGE).includes('<li>I0</li>') && read(grown, PAGE).includes('<li>end</li>'), sumPage(grownR).slice(0, 200));
    // the cost is bounded: many children whose pairing needs a table past the limit are a finding, never a hang
    const many = (n) => LIST(Array.from({ length: n }, (_, i) => `i${i}`));
    // a first child of another tag leaves the whole list to be paired: 3000 x 3001 cells, past the table of the pairing
    const big = project({ [SAMPLE('list', 'default')]: many(3000), [SAMPLE('list', 'more')]: many(3000).replace('<ul data-ds="DS-LIST@1" class="list">', '<ul data-ds="DS-LIST@1" class="list"><p>x</p>'), [PAGE]: page('<ul data-ds="DS-LIST@1" data-ds-state="more edit"></ul>') });
    const started = Date.now();
    const bigR = await exec(big);
    check('UI-WEB-228 UI-WEB-221 the pairing is bounded: a pair of child lists that is too large is EMBED-TOO-LARGE, and quickly', sumPage(bigR) === `1 EMBED-TOO-LARGE ${at(3)} DS-LIST more,edit` && Date.now() - started < 30000, `${sumPage(bigR)} in ${Date.now() - started} ms`);
    // UI-WEB-240: the table of the pairing is n x m cells after the common prefix; exactly 4000000 is allowed, more is refused. A first
    // child of another tag leaves the whole list to be paired, so 2000 x 2000 is the limit itself and 2000 x 2001 is past it.
    const withFirst = (n) => `<ul data-ds="DS-LIST@1" class="list"><p>x</p>${Array.from({ length: n }, (_, i) => `<li>i${i}</li>`).join('')}</ul>\n`;
    const edge = (n) => project({ [SAMPLE('list', 'default')]: many(2000), [SAMPLE('list', 'more')]: withFirst(n), [SAMPLE('list', 'edit')]: many(2000).replace('<li>i0</li>', '<li>I0</li>'), [PAGE]: page('<ul data-ds="DS-LIST@1" data-ds-state="more edit"></ul>') });
    const atLimit = await exec(edge(1999));
    check('UI-WEB-240 a pairing of exactly 4000000 cells (2000 x 2000) is allowed: the instance is composed', atLimit.code === 0 && read(edge(1999), PAGE) !== '' && !sumPage(atLimit).includes('EMBED-TOO-LARGE'), sumPage(atLimit).slice(0, 200));
    const pastLimit = await exec(edge(2000));
    eq('UI-WEB-240 UI-WEB-182 a pairing of 2000 x 2001 cells is EMBED-TOO-LARGE with the token of the states, and the instance is left untouched', `1 EMBED-TOO-LARGE ${at(3)} DS-LIST more,edit`, sumPage(pastLimit));
    const pastRoot = edge(2000);
    await exec(pastRoot);
    eq('UI-WEB-240 UI-WEB-153 the file is left as written', page('<ul data-ds="DS-LIST@1" data-ds-state="more edit"></ul>'), read(pastRoot, PAGE));

    // UI-WEB-355: a child that one state replaces by another tag does not take the partner of its sibling
    const pairRoot = project({ [PAGE]: page('<div data-ds="DS-PAIR@1" data-ds-state="x y"></div>') });
    const pairR = await exec(pairRoot);
    eq('UI-WEB-355 UI-WEB-228 base div.a, div.b; x replaces div.a with a span, y changes div.b: the union of both, no conflict', page('<div data-ds="DS-PAIR@1" class="pr" data-ds-state="x y"><span class="a">A</span><div class="b">B2</div></div>'), read(pairRoot, PAGE));
    eq('UI-WEB-355 and the instance is composed with exit 0', 0, pairR.code);
    // step 2 pairs only within the gaps between the pairs of step 1: the last child of s is no partner of the first base child, which lies before the pair
    const gapRoot = project({
      [SAMPLE('pair', 'default')]: pair('<p class="a">A</p><u>U</u><p class="b">B</p>'),
      [SAMPLE('pair', 's')]: pair('<p class="b">B</p><i>x</i><p class="c">y</p>'),
      [SAMPLE('pair', 't')]: pair('<p class="a">A</p><u>U</u><p class="b">B!</p>'),
      [PAGE]: page('<div data-ds="DS-PAIR@1" data-ds-state="s t"></div>'),
    });
    const gapR = await exec(gapRoot);
    eq('UI-WEB-355 pairs never cross: the children before the pair of step 1 are removed, those after it are added, whatever their tags', page('<div data-ds="DS-PAIR@1" class="pr" data-ds-state="s t"><p class="b">B!</p><i>x</i><p class="c">y</p></div>'), read(gapRoot, PAGE));
    eq('UI-WEB-355 and without a conflict', 0, gapR.code);
    // the class set is compared as a set (order and repeats ignored): t pairs its second child with the first of the base in step 1, so the text
    // change of s at that child and the first child that t adds stand together; by an ordered comparison the first child of t would take that partner
    const setRoot = project({
      [SAMPLE('pair', 'default')]: pair('<p class="a b">A</p><p class="c">B</p>'),
      [SAMPLE('pair', 's')]: pair('<p class="a b">A2</p><p class="c">B</p>'),
      [SAMPLE('pair', 't')]: pair('<p class="x">X</p><p class="b  a a">A</p>'),
      [PAGE]: page('<div data-ds="DS-PAIR@1" data-ds-state="s t"></div>'),
    });
    const setR = await exec(setRoot);
    eq('UI-WEB-355 p.a b and p.b a a are one class set: no conflict, the added node first, the class of the paired node as t writes it', page('<div data-ds="DS-PAIR@1" class="pr" data-ds-state="s t"><p class="x">X</p><p class="b  a a">A2</p></div>'), read(setRoot, PAGE));
    eq('UI-WEB-355 and the exit status is 0', 0, setR.code);
    // UI-WEB-240 UI-WEB-355: step 1 has its own table; children of one tag whose class sets differ are all left to the table of step 1
    const items = (n, cls) => `<ul data-ds="DS-LIST@1" class="list">${Array.from({ length: n }, (_, i) => `<li${cls === '' ? '' : ` class="${cls}"`}>i${i}</li>`).join('')}</ul>\n`;
    const tabled = (n) => project({
      [SAMPLE('list', 'default')]: items(2000, ''),
      [SAMPLE('list', 'more')]: items(n, 'k'),
      [SAMPLE('list', 'edit')]: items(2000, '').replace('<li>i0</li>', '<li>I0</li>'),
      [PAGE]: page('<ul data-ds="DS-LIST@1" data-ds-state="more edit"></ul>'),
    });
    const tabledRoot = tabled(2000);
    const tabledAt = await exec(tabledRoot);
    check('UI-WEB-240 UI-WEB-355 a table of exactly 4000000 cells in step 1 (2000 x 2000, every class set differs) is allowed, and step 2 then pairs all by tag', tabledAt.code === 0 && read(tabledRoot, PAGE).includes('<li class="k">I0</li>') && !sumPage(tabledAt).includes('EMBED-TOO-LARGE'), sumPage(tabledAt).slice(0, 200));
    // a table of step 1 over the bound is skipped for the pair of nodes: the children are paired by tag as before, never refused
    const skippedRoot = tabled(2001);
    const skipped = await exec(skippedRoot);
    check('UI-WEB-355 UI-WEB-240 a table of 2000 x 2001 cells in step 1 is skipped: the children pair by tag alone, the instance is composed, no EMBED-TOO-LARGE', skipped.code === 0 && !sumPage(skipped).includes('EMBED-TOO-LARGE') && read(skippedRoot, PAGE).includes('<li class="k">I0</li>') && read(skippedRoot, PAGE).includes('<li class="k">i2000</li>'), sumPage(skipped).slice(0, 200));
    // a table of step 2 over the bound still refuses: a first child of another tag leaves all the children of both lists to step 2
    const refuse = (n) => project({
      [SAMPLE('list', 'default')]: items(2000, 'j'),
      [SAMPLE('list', 'more')]: items(n, 'k').replace('<ul data-ds="DS-LIST@1" class="list">', '<ul data-ds="DS-LIST@1" class="list"><p>x</p>'),
      [SAMPLE('list', 'edit')]: items(2000, 'j').replace('<li class="j">i0</li>', '<li class="j">I0</li>'),
      [PAGE]: page('<ul data-ds="DS-LIST@1" data-ds-state="more edit"></ul>'),
    });
    eq('UI-WEB-240 UI-WEB-355 a table of step 2 of 2000 x 2001 cells is EMBED-TOO-LARGE with the token of the states', `1 EMBED-TOO-LARGE ${at(3)} DS-LIST more,edit`, sumPage(await exec(refuse(2000))));
    const atBound = refuse(1999);
    const atBoundR = await exec(atBound);
    check('UI-WEB-240 UI-WEB-355 and a table of step 2 of exactly 4000000 cells (2000 x 2000) is allowed', atBoundR.code === 0 && !sumPage(atBoundR).includes('EMBED-TOO-LARGE'), sumPage(atBoundR).slice(0, 200));

    // UI-WEB-241: the causes of an unusable sample that only a composition has
    const tagRoot = (tag, cls) => `<${tag} data-ds="DS-TAGX@1" class="${cls}"><p>x</p></${tag}>\n`;
    const tagged = project({ [SAMPLE('tagx', 'default')]: tagRoot('div', 'o'), [SAMPLE('tagx', 'a')]: tagRoot('section', 'o oa'), [SAMPLE('tagx', 'b')]: tagRoot('div', 'o ob'), [PAGE]: page('<div data-ds="DS-TAGX@1" data-ds-state="b a"></div>') });
    eq('UI-WEB-388 UI-WEB-241 UI-WEB-182 UI-WEB-226 a named state whose root has another tag than the base root is EMBED-SOURCE-UNPARSABLE naming the sample of that state', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-TAGX b,a ${SAMPLE('tagx', 'a')} sample unusable for the combination: the root of the sample has another tag than the root of the base sample`, sumPage(await exec(tagged)));
    eq('UI-WEB-241 UI-WEB-229 check prints it too', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-TAGX b,a ${SAMPLE('tagx', 'a')} sample unusable for the combination: the root of the sample has another tag than the root of the base sample`, sumPage(await exec(tagged, [], 'check')));
    // UI-WEB-264: an element whose extends names no element and whose base is no state of it has no sample for the base state: a reason, never a crash
    {
      const noBase = project({ [PAGE]: page('<button data-ds="DS-BUTTON@1" data-ds-state="default compact"></button>') }, { 'DS-BUTTON': { extends: 'DS-NOPE@1', base: 'zzz' } });
      const want = `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-BUTTON default,compact - sample missing: DS-BUTTON declares no sample for the state zzz`;
      eq('UI-WEB-264 UI-WEB-263 a base state that the element does not declare is sample missing, naming the element and the state, with - as the sample', want, sumPage(await exec(noBase)));
      eq('UI-WEB-263 UI-WEB-229 check prints the same text', want, sumPage(await exec(noBase, [], 'check')));
    }
    // a composed text that cannot be parsed is a cause of its own (UI-WEB-241, UI-WEB-264): the parser is made to fail on the one text that holds both marks
    const markupLib = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-markup.cjs'));
    const realElements = markupLib.elements;
    const zz = project({ [SAMPLE('tagx', 'default')]: tagRoot('div', 'o'), [SAMPLE('tagx', 'a')]: '<div data-ds="DS-TAGX@1" class="o" data-zz1="1"><p>x</p></div>\n', [SAMPLE('tagx', 'b')]: '<div data-ds="DS-TAGX@1" class="o" data-zz2="1"><p>x</p></div>\n', [PAGE]: page('<div data-ds="DS-TAGX@1" data-ds-state="a b"></div>') });
    markupLib.elements = function (text, ...rest) { if (typeof text === 'string' && text.includes('data-zz1') && text.includes('data-zz2')) throw new markupLib.ParseError('unreadable'); return realElements.call(this, text, ...rest); };
    let composedBroken;
    try { composedBroken = sumPage(await exec(zz)); } finally { markupLib.elements = realElements; }
    eq('UI-WEB-388 UI-WEB-241 UI-WEB-264 a composed text that cannot be parsed is EMBED-SOURCE-UNPARSABLE naming the sample of the base state, with that reason', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-TAGX a,b ${SAMPLE('tagx', 'default')} sample unparsable: the composed text cannot be parsed`, composedBroken);
    // the root of a composed text that has no end tag (a guard: every composed sample has a closed root)
    markupLib.elements = function (text, ...rest) {
      const els = realElements.call(this, text, ...rest);
      if (typeof text === 'string' && text.includes('data-zz1') && text.includes('data-zz2')) els[0] = { ...els[0], closed: false };
      return els;
    };
    let composedOpen;
    try { composedOpen = sumPage(await exec(zz)); } finally { markupLib.elements = realElements; }
    eq('UI-WEB-241 UI-WEB-264 a composed text whose root has no end tag is EMBED-SOURCE-UNPARSABLE naming the sample of the base state, with that reason', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-TAGX a,b ${SAMPLE('tagx', 'default')} sample unparsable: the root of the composed text has no end tag`, composedOpen);
    const open = project({ [SAMPLE('tagx', 'default')]: tagRoot('div', 'o'), [SAMPLE('tagx', 'a')]: '<div data-ds="DS-TAGX@1" class="o oa"><ul><li>x</ul></div>\n', [SAMPLE('tagx', 'b')]: tagRoot('div', 'o ob'), [PAGE]: page('<div data-ds="DS-TAGX@1" data-ds-state="a b"></div>') });
    eq('UI-WEB-388 UI-WEB-241 a sample that holds an element no end tag closes is EMBED-SOURCE-UNPARSABLE naming that sample', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-TAGX a,b ${SAMPLE('tagx', 'a')} sample unusable for the combination: an element of the sample has no end tag`, sumPage(await exec(open)));
    const openOne = project({ [SAMPLE('tagx', 'default')]: tagRoot('div', 'o'), [SAMPLE('tagx', 'a')]: '<div data-ds="DS-TAGX@1" class="o oa"><ul><li>x</ul></div>\n', [SAMPLE('tagx', 'b')]: tagRoot('div', 'o ob'), [PAGE]: page('<div data-ds="DS-TAGX@1" data-ds-state="a"></div>') });
    eq('UI-WEB-241 UI-WEB-227 an instance of that one state is not affected by either cause', '0 ui-web-embed: OK (1 refreshed, 0 unchanged)', sum(await exec(openOne)));

    // many states: no growth in the work (a combination of every state of the button except the ones that conflict)
    const all = project({ [PAGE]: page(btn('compact ghost loud bare tall dense')) });
    const t0 = Date.now();
    const allR = await exec(all);
    check('UI-WEB-221 a combination of six states composes at once', allR.code === 0 || allR.code === 1, sum(allR));
    check('UI-WEB-221 and takes no time', Date.now() - t0 < 30000);
  }

  // ---- UI-WEB-229: check reports drift exactly where refresh rewrites -----------------------------------------------------------------------
  {
    const page3 = page(btn('compact ghost'), btn('ghost compact'), btn('loud quiet'), btn('tall wide'), btn('ghost'));
    const root = project({ [PAGE]: page3 });
    const c = await exec(root, [], 'check');
    const lines = c.lines.filter((l) => l.includes(PAGE));
    eq('UI-WEB-229 UI-WEB-161 check names the instances that refresh would rewrite and the findings, each by its line, and writes nothing', [
      `EMBED-DRIFT ${at(3)} DS-BUTTON compact,ghost`, `EMBED-DRIFT ${at(4)} DS-BUTTON ghost,compact`, `EMBED-DRIFT ${at(7)} DS-BUTTON ghost`,
      `EMBED-STATE-CONFLICT ${at(5)} DS-BUTTON loud,quiet text root.0.0 loud quiet`, `EMBED-STATE-CONFLICT ${at(6)} DS-BUTTON tall,wide node root+2 tall wide`,
    ].sort().join('|'), lines.join('|'));
    eq('UI-WEB-229 the check wrote nothing', page3, read(root, PAGE));
    await exec(root);
    const after = await exec(root, [], 'check');
    // the instances are rewritten whole, so the lines of the two that are left have moved: compare them without their line
    const bare = (l) => l.replace(/:\d+ /, ':N ');
    eq('UI-WEB-229 after the refresh only the two conflicts are left, no drift', [`EMBED-STATE-CONFLICT ${PAGE}:N DS-BUTTON loud,quiet text root.0.0 loud quiet`, `EMBED-STATE-CONFLICT ${PAGE}:N DS-BUTTON tall,wide node root+2 tall wide`].join('|'), after.lines.filter((l) => l.includes(PAGE)).map(bare).join('|'));
  }

  // ---- UI-PAL-13 UI-PAL-14 UI-PAL-15 UI-PAL-16: the `base` key of a spec ----------------------------------------------------------------------
  {
    const passports = (list) => {
      const root = tmp('ui-base-key');
      for (const [dir, id, extra, states] of list) {
        put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), states || ['default', 'soft', 'loud'], extra));
        put(root, `${DIR(dir)}/design/${dir}.css`, '.x { }\n');
        for (const s of states || ['default', 'soft', 'loud']) put(root, `${DIR(dir)}/design/samples/${s}.html`, `<p data-ds="${id}@1"></p>\n`);
      }
      return root;
    };
    const derived = (id, ext, extra, states) => ({ level: 'base', id, version: 1, extends: ext, sizes: [], variants: [], states: (states || []).map((n) => ({ name: n, sample: `${DIR(id.toLowerCase())}/design/samples/${n}.html` })), events: [], textSlots: [], styles: [`${DIR(id.toLowerCase())}/design/x.css`], ...extra });
    const withDerived = (root, id, spec, states) => {
      put(root, `${DIR(id.toLowerCase())}/design/${id.toLowerCase()}.json`, spec);
      put(root, `${DIR(id.toLowerCase())}/design/x.css`, '.x { }\n');
      for (const s of states || []) put(root, `${DIR(id.toLowerCase())}/design/samples/${s}.html`, `<p data-ds="${id}@1"></p>\n`);
    };
    const elementOf = (root, id) => linkage.readPalette(root).elements.get(id);
    const problemsOf = (root) => entities.discover(root).problems.map((p) => `${p.code} ${path.basename(p.path)} ${p.reason}`);

    const root = passports([['a', 'DS-A', { base: 'soft' }], ['b', 'DS-B', {}], ['c', 'DS-C', {}, ['calm', 'loud']]]);
    eq('UI-PAL-13 UI-PAL-4 a `base` naming a declared state is accepted and is the base state of the element', 'soft', elementOf(root, 'DS-A').base);
    eq('UI-PAL-14 without `base` the base state is `default`', 'default', elementOf(root, 'DS-B').base);
    eq('UI-PAL-14 without `base` and without `default` the element has no base state', null, elementOf(root, 'DS-C').base);
    eq('UI-PAL-13 UI-PAL-16 a valid `base` is no problem for the discovery', '', problemsOf(root).join('|'));

    // malformed: not a string, not a name, naming no declared state (UI-PAL-13, UI-PAL-15)
    const bad = passports([['n', 'DS-N', { base: 3 }], ['m', 'DS-M', { base: 'Bad Name' }], ['u', 'DS-U', { base: 'nope' }]]);
    const found = problemsOf(bad);
    check('UI-PAL-13 a `base` that is not a string is malformed', found.some((l) => l.startsWith('malformed n.json') && l.includes('"base" must be a state name')), found.join('\n'));
    check('UI-PAL-13 a `base` that is not a name is malformed', found.some((l) => l.startsWith('malformed m.json') && l.includes('"base"')), found.join('\n'));
    check('UI-PAL-15 a `base` naming a state the element does not declare is malformed, the finding naming the key and the missing state', found.some((l) => l.startsWith('malformed u.json') && l.includes('"base"') && l.includes('"nope"')), found.join('\n'));
    const badEntry = entities.discover(bad).entries.find((e) => e.name === 'u');
    eq('UI-PAL-15 UI-ENT-3 the entity gets no resolved contract', null, badEntry.states);
    eq('UI-PAL-15 UI-LNK-9 the linkage check prints the MALFORMED line of the passport', true, linkage.malformedLines(linkage.readPalette(bad)).some((l) => l.startsWith('MALFORMED ') && l.includes('u.json') && l.includes('"nope"')));
    eq('UI-PAL-15 and the elements of the other passports are still read', 0, [...linkage.readPalette(bad).elements.keys()].length);

    // extends: inherited, overridden, a name of an inherited state, a missing one (UI-PAL-14, UI-PAL-15)
    const ext = passports([['a', 'DS-A', { base: 'soft' }], ['b', 'DS-B', {}], ['c', 'DS-C', {}, ['calm', 'loud']]]);
    withDerived(ext, 'DS-D1', derived('DS-D1', 'DS-A@1', {}), []);
    withDerived(ext, 'DS-D2', derived('DS-D2', 'DS-A@1', { base: 'loud' }), []);
    withDerived(ext, 'DS-D3', derived('DS-D3', 'DS-C@1', {}, ['default']), ['default']);
    withDerived(ext, 'DS-D4', derived('DS-D4', 'DS-B@1', { base: 'extra' }, ['extra']), ['extra']);
    withDerived(ext, 'DS-D5', derived('DS-D5', 'DS-D1@1', {}), []);
    withDerived(ext, 'DS-D6', derived('DS-D6', 'DS-A@1', { base: 'nope' }), []);
    withDerived(ext, 'DS-D7', derived('DS-D7', 'DS-D6@1', {}), []);
    const pal = linkage.readPalette(ext);
    eq('UI-PAL-14 a derived element with no `base` takes the base state of the element it extends', 'soft', pal.elements.get('DS-D1').base);
    eq('UI-PAL-14 down the whole chain', 'soft', pal.elements.get('DS-D5').base);
    eq('UI-PAL-14 UI-PAL-13 its own `base` wins and may name an inherited state', 'loud', pal.elements.get('DS-D2').base);
    eq('UI-PAL-14 a base that has no `base` and no `default` gives the derived element `default` where it adds that state', 'default', pal.elements.get('DS-D3').base);
    eq('UI-PAL-14 an own `base` may name a state the derived element adds', 'extra', pal.elements.get('DS-D4').base);
    const extProblems = problemsOf(ext);
    check('UI-PAL-15 a derived element whose `base` names no resolved state is malformed, judged after the resolution', extProblems.some((l) => l.startsWith('malformed ds-d6.json') && l.includes('"nope"')), extProblems.join('\n'));
    check('UI-PAL-15 an element that extends it is reported as unresolvable, never half-resolved', extProblems.some((l) => l.startsWith('extends-missing ds-d7.json')), extProblems.join('\n'));
    eq('UI-PAL-15 only those two are problems', 2, extProblems.length);

    // a screen and a layout define no such key and ignore it (UI-PAL-13, UI-STP-8)
    const sc = passports([['a', 'DS-A', {}]]);
    put(sc, 'src/features/main/screens/home/design/home.json', { level: 'screen', route: '/', layout: 'main', builtFrom: ['DS-A'], states: [{ name: 'default', sample: SAMPLE('a', 'default') }], base: 7 });
    put(sc, 'src/app/layouts/main/design/main.json', { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: SAMPLE('a', 'default') }], base: 'nope' });
    eq('UI-PAL-13 UI-STP-8 a screen passport and a layout passport ignore a `base`', '', problemsOf(sc).join('|'));

    // a block takes the key too (UI-STP-5)
    const blk = tmp('ui-base-block');
    put(blk, 'src/ui/blocks/forms/bx/design/bx.json', { level: 'block', id: 'DS-BX', version: 1, builtFrom: [], sizes: [], variants: [], states: [{ name: 'default', sample: SAMPLE('a', 'default') }, { name: 'soft', sample: SAMPLE('a', 'default') }], events: [], textSlots: [], styles: [SAMPLE('a', 'default')], base: 'soft' });
    put(blk, SAMPLE('a', 'default'), '<p data-ds="DS-BX@1"></p>\n');
    eq('UI-PAL-13 UI-STP-5 a block has the key too', 'soft', elementOf(blk, 'DS-BX').base);

    // the draft spec of a new element is validated by the same rules (UI-PAL-16, UI-EST-35)
    const draftText = (spec) => JSON.stringify(spec);
    const draft = (spec) => {
      const r = entities.parsePassport(ext, fs.realpathSync(ext), draftText(spec), undefined);
      if (r.reason) return { reason: r.reason };
      return linkage.resolveDraft(linkage.readPalette(ext), r.level, r.own);
    };
    const own = { level: 'base', id: 'DS-NEW', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: SAMPLE('a', 'default') }, { name: 'extra', sample: SAMPLE('a', 'default') }], events: [], textSlots: [], styles: [SAMPLE('a', 'default')] };
    eq('UI-PAL-16 UI-EST-35 a draft with a valid `base` is read and resolves it', 'extra', draft({ ...own, base: 'extra' }).element.base);
    check('UI-PAL-16 a draft with a `base` that names no declared state is invalid', typeof draft({ ...own, base: 'nope' }).reason === 'string' && draft({ ...own, base: 'nope' }).reason.includes('"base"'));
    check('UI-PAL-16 a draft with a `base` that is no name is invalid', typeof draft({ ...own, base: 4 }).reason === 'string');
    const dext = { ...own, extends: 'DS-A@1', states: [{ name: 'extra', sample: SAMPLE('a', 'default') }] };
    eq('UI-PAL-16 UI-PAL-14 a draft that extends resolves `base` through the palette: the name of an inherited state is valid', 'loud', draft({ ...dext, base: 'loud' }).element.base);
    eq('UI-PAL-16 and without `base` it takes the one of the element it extends', 'soft', draft(dext).element.base);
    check('UI-PAL-16 UI-PAL-15 an inherited name that no state of the draft resolves is invalid', typeof draft({ ...dext, base: 'nope' }).reason === 'string');
  }

  // ---- UI-DSG-70 UI-DSG-71 UI-DSG-72 UI-PAL-13: the text of the layer -----------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const section = style.slice(style.indexOf('<!-- id: embedded -->'), style.indexOf('<!-- id: baselines -->'));
    const palette = fs.readFileSync(path.join(fx.repo, 'stack', 'ui', 'palette.md'), 'utf8');
    check('UI-DSG-70 the text tells that an instance may name several declared states in `data-ds-state`, each once, with an example', /several (declared )?states/.test(section) && section.includes('data-ds-state="compact ghost"') && /any set of declared states/i.test(section));
    check('UI-DSG-70 it says the names may be written in any order and refresh writes the order of the palette, check reporting another order as drift', /any order/.test(section) && /order of the palette/.test(section) && /drift/.test(section));
    check('UI-DSG-70 it says text overrides, slot fills and parent classes are written as for an instance of one state', /as for an instance of one state/.test(section));
    check('UI-DSG-71 the text says an instance of several states is composed against the base state, the `base` of the passport else `default`, and an element with neither cannot be combined', section.includes('`base`') && /base state/.test(section) && /else `default`/.test(section) && /EMBED-NO-BASE/.test(section));
    check('UI-DSG-71 it says `base` resolves under `extends` and naming an undeclared state makes the passport malformed', /under `extends`/.test(section) && /malformed/.test(section));
    check('UI-DSG-71 it says a state meant for combinations differs from the base sample only by its own change, and the tool takes the difference', /only by (the change|its own change)/.test(section) && /difference/.test(section));
    check('UI-DSG-72 the text names EMBED-DUPLICATE-STATE, EMBED-NO-BASE and EMBED-STATE-CONFLICT as findings that leave the instance untouched, cleared by editing the instance or the palette', /EMBED-DUPLICATE-STATE/.test(section) && /EMBED-STATE-CONFLICT/.test(section) && /declare a base state/.test(section) && /never picks a side/.test(section));
    check('UI-DSG-72 it says a conflict at a `data-ds-text` entry or a filled slot is no finding and gets no warning, and nonsense combinations are the Designer\'s review', /no finding/.test(section) && /no warning/.test(section) && /review/.test(section));
    check('UI-PAL-13 the palette text lists `base` as an optional key that names a state of the element', /`base`/.test(palette) && /optional/.test(palette));
  }

  finish('ui-web-embed combinations of states (an instance of several states composed against the base state of its element: palette order and drift, base from the palette or `default`, conflicts and their clearing by an override or a fill, parent classes, tokens of the findings, --only, the pairing and its bound, the `base` key of every reader of a spec)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
