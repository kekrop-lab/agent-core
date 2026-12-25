// tests/lib/ui-web-embed-nested-attr-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the owned attributes that a nested instance outside
// every slot fill passes through to the composite that embeds it (facts UI-WEB-453 to UI-WEB-457, UI-DSG-100, UI-DSG-101, and the facts they edit,
// named in the label of each case: UI-WEB-337, UI-WEB-247, UI-WEB-430, UI-WEB-412): an instance of the composite carries its own value or none at
// the node of the nested instance, `refresh` keeps it, `check` finds no drift, `convert` matches a copy that differs only there, an open fill
// stays the nearest instance's, and two states that differ only there are `EMBED-STATE-INDISTINCT`. The fixture is a project of neutral elements
// (a link that owns its `href`, a field that embeds a link, a bar that embeds a field, a pair of boxes whose fills hold links, a chip that owns a
// `style` and a row that embeds it, a page); no Storybook, no browser. The command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const CSS = (name) => `${DIR(name)}/design/${name}.css`;
const PAGE = SAMPLE('page');

// The link owns its `href`. The field embeds a link whose record lists `href` (the refreshed form of an instance, so no sample is drift).
const LINK = '<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="href">Go</a>\n';
const nestedLink = (attrs) => `<a data-ds="DS-LINK@1" class="link"${attrs} data-ds-state="default">Go</a>`;
const ownLink = (href) => `<a data-ds="DS-LINK@1" class="link" href="${href}" data-ds-state="default" data-ds-attr="href">Go</a>`;
// A copy of the link inside a sample, with no state: the markup of the sample holds it as written.
const copyLink = (attrs) => `<a data-ds="DS-LINK@1" class="link"${attrs}>Go</a>`;
const fieldSample = (inner, cls = 'field') => `<label data-ds="DS-FIELD@1" class="${cls}"><span class="field__name">Name</span>${inner}</label>\n`;
const FIELD = fieldSample(ownLink('/n'));
// An instance of the field on a page, with the markup of the nested link as the instance holds it.
const fieldInst = (inner, cls = 'field') => `<label data-ds="DS-FIELD@1" class="${cls}" data-ds-state="default"><span class="field__name">Name</span>${inner}</label>`;
// The bar embeds a field, which embeds a link: the link is a nested root of a nested root.
const BAR = `<div data-ds="DS-BAR@1" class="bar">${fieldInst(ownLink('/n'))}</div>\n`;
const TRIVIAL_BAR = '<div data-ds="DS-BAR@1" class="bar">x</div>\n';
const barInst = (inner) => `<div data-ds="DS-BAR@1" class="bar" data-ds-state="default">${inner}</div>`;
// The pair: two boxes whose slots carry one name, so the pair marks neither (UI-WEB-335) and the fills are the boxes' own.
const BOX = '<div data-ds="DS-BOX@1" class="box"><div class="box__body" data-ds-slot="body">Empty</div></div>\n';
const box = (body) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body">${body}</div></div>`;
const pairSample = (href) => `<div data-ds="DS-PAIR@1" class="pair">${box(ownLink(href))}${box('b')}</div>\n`;
const pairInst = (href) => `<div data-ds="DS-PAIR@1" class="pair" data-ds-state="default">${box(ownLink(href))}${box('b')}</div>`;
// The chip owns a `style` of custom properties; the row embeds one.
const CHIP = '<span data-ds="DS-CHIP@1" class="chip" style="--w: 1" data-ds-attr="style">x</span>\n';
const chipIn = (style) => (style === null ? '<span data-ds="DS-CHIP@1" class="chip" data-ds-state="default">x</span>' : `<span data-ds="DS-CHIP@1" class="chip" style="${style}" data-ds-state="default" data-ds-attr="style">x</span>`);
const rowSample = (inner) => `<p data-ds="DS-ROW@1" class="row">${inner}</p>\n`;
const rowInst = (inner) => `<p data-ds="DS-ROW@1" class="row" data-ds-state="default">${inner}</p>`;
// The stack owns its `variant` and has a slot; the tile embeds one that it fills itself, so the root of the sample of the tile is both a closed node
// (UI-WEB-442) and a nested root that records an owned attribute (UI-WEB-453).
const STACK = '<div data-ds="DS-STACK@1" class="stack" variant="a" data-ds-slot="content" data-ds-attr="variant">Empty</div>\n';
const TILE_SAMPLE = '<section data-ds="DS-TILE@1" class="tile"><h2 class="tile__h" data-ds-text="t">Tile</h2><div data-ds="DS-STACK@1" class="stack" variant="a" data-ds-state="default" data-ds-slot="content" data-ds-closed-slot="content" data-ds-attr="variant"><p>fill</p></div></section>\n';
const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;

const ELEMENTS = [['link', 'DS-LINK', ['default']], ['field', 'DS-FIELD', ['default']], ['bar', 'DS-BAR', ['default']], ['box', 'DS-BOX', ['default']], ['pair', 'DS-PAIR', ['default']], ['chip', 'DS-CHIP', ['default']], ['row', 'DS-ROW', ['default']], ['stack', 'DS-STACK', ['default']], ['tile', 'DS-TILE', ['default']], ['page', 'DS-PAGE', ['default']]];

function passport(id, dir, states, extra) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`], ...extra };
}

// `files` replaces or adds files by repo-relative path (null removes one); `states` maps an element to its list of states (their samples in `files`);
// `extra` maps an element to the keys of its passport. The bar embeds the field, so a sample of the field that is not the default one leaves the
// bar stale: it becomes a trivial sample unless the case writes it.
function project(files = {}, states = {}, extra = {}) {
  const root = tmp('ui-web-embed-nested-attr');
  const samples = {
    [SAMPLE('link')]: LINK, [SAMPLE('field')]: FIELD, [SAMPLE('bar')]: BAR, [SAMPLE('box')]: BOX, [SAMPLE('pair')]: pairSample('/n'), [SAMPLE('chip')]: CHIP,
    [SAMPLE('row')]: rowSample(chipIn('--w: 1')), [SAMPLE('stack')]: STACK, [SAMPLE('tile')]: TILE_SAMPLE, [PAGE]: PAGE_SAMPLE,
  };
  if (SAMPLE('field') in files && !(SAMPLE('bar') in files)) files = { ...files, [SAMPLE('bar')]: TRIVIAL_BAR };
  for (const [dir, id, names] of ELEMENTS) {
    // The chip lists its custom properties, so the sample of its root may declare `style` (UI-WEB-380).
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), states[dir] || names, { ...(dir === 'chip' ? { customProperties: ['--w'] } : {}), ...(extra[dir] || {}) }));
    put(root, CSS(dir), `.${dir} { }\n`);
  }
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(Object.assign(samples, files))) {
    if (content === null) fs.rmSync(path.join(root, ...rel.split('/')), { force: true });
    else put(root, rel, content);
  }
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
// The counts of the instances that a run judges are the fixture's (every sample of the palette holds some), so they are no part of a verdict
// here: `N` and `M` stand for them, and the number of refreshed instances stays.
const sum = (r) => `${r.code} ${r.lines.join('|')}`.replace(/\(\d+ checked, \d+ unmarked[^)]*\)/g, '(N checked, M unmarked)').replace(/, \d+ unchanged\)/g, ', N unchanged)');
const at = (n) => `${PAGE}:${n}`;
const CHECK_OK = '0 ui-web-embed: OK (N checked, M unmarked)';
const NO_DRIFT = '0 ui-web-embed: OK (0 refreshed, N unchanged)';
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const IND = (el, second, s1, s2) => `EMBED-STATE-INDISTINCT ${SAMPLE(el, second)}:1 DS-${el.toUpperCase()} ${s1} ${s2}`;
const indistinct = (r) => JSON.stringify(r.lines.filter((l) => l.startsWith('EMBED-STATE-INDISTINCT')));
const summary = (r) => `${r.code} ${r.lines.filter((l) => l.startsWith('ui-web-embed: convert')).join('|')}`;

// check, refresh and a second refresh of the project: the three verdicts and the page after the first refresh.
async function verdicts(root) {
  const c = sum(await exec(root, 'check'));
  const r1 = sum(await exec(root, 'refresh'));
  const after1 = read(root, PAGE);
  const r2 = sum(await exec(root, 'refresh'));
  return { c, r1, r2, same: after1 === read(root, PAGE), text: after1 };
}

(async () => {
  // ---- UI-WEB-453, UI-WEB-454: the owned attribute of a nested root is an owned place of every instance of the composite ---------------------------
  {
    const own = page(fieldInst(ownLink('/mine')));
    const v = await verdicts(project({ [PAGE]: own }));
    eq('UI-WEB-453 UI-WEB-454 an instance that carries its own href at the nested link is no drift', CHECK_OK, v.c);
    eq('UI-WEB-454 UI-WEB-256 refresh writes no byte of it', NO_DRIFT, v.r1);
    eq('UI-WEB-454 UI-WEB-155 and the second refresh changes nothing', NO_DRIFT, v.r2);
    eq('UI-WEB-454 the page is the same bytes', own, v.text);

    // The absence of the attribute is the instance's own (UI-WEB-251: the sample's value is no default).
    const absent = page(fieldInst(nestedLink('')));
    const a = await verdicts(project({ [PAGE]: absent }));
    eq('UI-WEB-453 UI-WEB-251 an instance that carries no href at the nested link, and no record there, is no drift', CHECK_OK, a.c);
    eq('UI-WEB-454 refresh keeps the absence and writes nothing', `${NO_DRIFT}|${absent}`, `${a.r1}|${a.text}`);

    // An instance that holds no node at all is refreshed to the instance that carries nothing there, not to the default of the sample.
    const empty = project({ [PAGE]: page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"></label>') });
    await exec(empty, 'refresh');
    eq('UI-WEB-453 UI-WEB-251 the value of the sample is no default: an instance with no node is refreshed with no href and no record at the nested link', page(fieldInst(nestedLink(''))), read(empty, PAGE));

    // The attribute that the instance writes and does not list is not carried: drift, and the rewrite drops it (UI-WEB-454, UI-WEB-251).
    const unlisted = page(fieldInst(nestedLink(' href="/mine"')));
    const u = await verdicts(project({ [PAGE]: unlisted }));
    eq('UI-WEB-454 UI-WEB-161 an attribute written at the nested link and not listed in its record is EMBED-DRIFT', `1 EMBED-DRIFT ${at(3)} DS-FIELD default`, u.c);
    eq('UI-WEB-454 UI-WEB-251 refresh drops it, and the second refresh changes nothing', `${page(fieldInst(nestedLink('')))}|true|${NO_DRIFT}`, `${u.text}|${u.same}|${u.r2}`);

    // A name that the sample records and the nested node lacks, on a copy that the sample holds as written: the carried attribute stands right
    // after the record (UI-WEB-252).
    const lacking = fieldSample(copyLink(' data-ds-attr="href"'));
    const lackingInst = page(fieldInst(copyLink(' data-ds-attr="href" href="/x"')));
    const l = await verdicts(project({ [SAMPLE('field')]: lacking, [PAGE]: lackingInst }));
    eq('UI-WEB-453 UI-WEB-252 a carried href that the sample lacks at the node stands after the record: no drift, and refresh keeps it', `${CHECK_OK}|${NO_DRIFT}|${lackingInst}`, `${l.c}|${l.r1}|${l.text}`);

    // A nested root of a nested root is such a node as well, and each node is a place of its own (UI-WEB-453).
    const bar = page(barInst(fieldInst(ownLink('/deep'))));
    const b = await verdicts(project({ [PAGE]: bar }));
    eq('UI-WEB-453 the link in the field in the bar: the own href of the instance of the bar is no drift', `${CHECK_OK}|${NO_DRIFT}|${bar}`, `${b.c}|${b.r1}|${b.text}`);
    const two = { [SAMPLE('field')]: fieldSample(`${ownLink('/a')}${ownLink('/b')}`) };
    const t = await verdicts(project({ ...two, [PAGE]: page(fieldInst(`${ownLink('/x')}${nestedLink('')}`)) }));
    eq('UI-WEB-453 two nested roots of one element are chosen independently: one carries a value, the other none', `${CHECK_OK}|${NO_DRIFT}`, `${t.c}|${t.r1}`);
    eq('UI-WEB-453 and both carry their own', CHECK_OK, sum(await exec(project({ ...two, [PAGE]: page(fieldInst(`${ownLink('/x')}${ownLink('/y')}`)) }), 'check')));

    // An instance that is stale elsewhere is rewritten around its own values.
    const stale = page(fieldInst(ownLink('/mine')).replace('>Name<', '>Old<'));
    const s = await verdicts(project({ [PAGE]: stale }));
    eq('UI-WEB-454 UI-WEB-256 an instance that is stale elsewhere is EMBED-DRIFT', `1 EMBED-DRIFT ${at(3)} DS-FIELD default`, s.c);
    eq('UI-WEB-454 refresh rewrites it around its own href, and the second refresh changes nothing', `${page(fieldInst(ownLink('/mine')))}|true|${NO_DRIFT}`, `${s.text}|${s.same}|${s.r2}`);
  }

  // ---- UI-WEB-454, UI-WEB-253: a listed name that the sample no longer records, or that the nested element does not write ----------------------------
  {
    const tail = `${at(3)} DS-FIELD default`;
    const notRecorded = project({ [PAGE]: page(fieldInst('<a data-ds="DS-LINK@1" class="link" href="/n" id="a" data-ds-state="default" data-ds-attr="href id">Go</a>')) });
    eq('UI-WEB-454 UI-WEB-253 a name that the sample does not record on the nested link is EMBED-NO-TARGET with the name as the entry', `1 EMBED-NO-TARGET ${tail} id`, sum(await exec(notRecorded, 'check')));
    const noAttr = project({ [PAGE]: page(fieldInst('<a data-ds="DS-LINK@1" class="link" data-ds-state="default" data-ds-attr="href">Go</a>')) });
    eq('UI-WEB-454 a recorded name that the nested link does not write is EMBED-NO-TARGET', `1 EMBED-NO-TARGET ${tail} href`, sum(await exec(noAttr, 'check')));
    const twice = project({ [PAGE]: page(fieldInst('<a data-ds="DS-LINK@1" class="link" href="/n" data-ds-state="default" data-ds-attr="href href">Go</a>')) });
    eq('UI-WEB-454 the same name listed twice is EMBED-NO-TARGET', `1 EMBED-NO-TARGET ${tail} href`, sum(await exec(twice, 'check')));
    const before = read(noAttr, PAGE);
    await exec(noAttr, 'refresh');
    eq('UI-WEB-454 UI-WEB-181 the finding leaves the instance untouched with everything inside it', before, read(noAttr, PAGE));
    // The sample records nothing at the nested link any more: each instance that lists the name is a finding, never a silent loss.
    const dropped = project({ [SAMPLE('field')]: fieldSample(nestedLink('')), [PAGE]: page(fieldInst(ownLink('/mine'))) });
    eq('UI-WEB-454 UI-WEB-253 a sample that no longer records the name makes each instance that lists it EMBED-NO-TARGET', `1 EMBED-NO-TARGET ${tail} href`, sum(await exec(dropped, 'check')));
    // A node of the instance that stands at no node of the sample of the same element is stale, not a finding of this rule: the rewrite fixes it.
    const twoNested = { [SAMPLE('field')]: fieldSample(`${ownLink('/n')}${chipIn('--w: 1')}`) };
    const swapped = `<a data-ds="DS-LINK@1" class="link" href="/x" id="q" data-ds-state="default" data-ds-attr="href id">Go</a>`;
    const moved = project({ ...twoNested, [PAGE]: page(fieldInst(`${chipIn('--w: 9')}${swapped}`)) });
    eq('UI-WEB-454 an instance whose nested nodes stand in another order than the sample\'s is stale: EMBED-DRIFT, and no EMBED-NO-TARGET for what another element lists', `1 EMBED-DRIFT ${at(3)} DS-FIELD default`, sum(await exec(moved, 'check')));
    await exec(moved, 'refresh');
    eq('UI-WEB-454 and refresh rewrites it from the sample', true, read(moved, PAGE).indexOf('class="link"') < read(moved, PAGE).indexOf('class="chip"'));
    // A node of the instance that the sample holds in the default content of a slot that the instance fills elsewhere is no place: the fill is the
    // instance's, so its content is no finding of this rule (UI-WEB-454, UI-WEB-175).
    const slotted = fieldSample(`<div class="field__body" data-ds-slot="body">${ownLink('/n')}</div>`);
    const elsewhere = `<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name">Name</span><div class="field__body">${ownLink('/mine')}</div><p data-ds-slot="body">filled</p></label>`;
    const sl = project({ [SAMPLE('field')]: slotted, [PAGE]: page(elsewhere) });
    const slOut = await exec(sl, 'check');
    check('UI-WEB-454 UI-WEB-175 a nested node of the instance that stands where the sample holds default slot content that the instance fills elsewhere is no EMBED-NO-TARGET', slOut.lines.some((l) => l.startsWith(`EMBED-DRIFT ${at(3)} DS-FIELD`)) && !slOut.lines.some((l) => l.startsWith('EMBED-NO-TARGET') && l.includes(' DS-FIELD ')), JSON.stringify(slOut.lines));
  }

  // ---- UI-WEB-456, UI-WEB-337: inside an open fill the owned attribute stays the nearest instance's -----------------------------------------------
  {
    eq('UI-WEB-456 UI-WEB-337 an instance of the pair that holds the sample\'s href in the fills is no drift', CHECK_OK, sum(await exec(project({ [PAGE]: page(pairInst('/n')) }), 'check')));
    const own = project({ [PAGE]: page(pairInst('/mine')) });
    // The two boxes record one slot name, so each fill is an own fill of the pair (UI-WEB-471) and the owned `href` of the link in it is a mark of the
    // pair (UI-WEB-472): the value of the instance is its own, no drift and no EMBED-NO-TARGET, and refresh keeps it.
    eq('UI-WEB-472 UI-WEB-456 a value of its own in the own fill of a box is a mark of the pair: no drift, and no EMBED-NO-TARGET', CHECK_OK, sum(await exec(own, 'check')));
    await exec(own, 'refresh');
    eq('UI-WEB-472 UI-WEB-474 refresh keeps the href of the instance', page(pairInst('/mine')), read(own, PAGE));
    // A node of the instance that stands where the sample holds a node of a fill (the instance wrote the box without the record of its slot, so
    // the node is no fill of it) is no place of the pair, whatever it lists: drift, and no EMBED-NO-TARGET (UI-WEB-456, UI-WEB-337).
    const noRecord = `<div data-ds="DS-PAIR@1" class="pair" data-ds-state="default"><div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body">${ownLink('/n').replace('href="/n"', 'href="/n" id="z"').replace('data-ds-attr="href"', 'data-ds-attr="href id"')}</div></div></div>`;
    eq('UI-WEB-456 UI-WEB-337 a record at the place of a node in the fill of a box in the sample is no place of the pair: only drift, no EMBED-NO-TARGET', `1 EMBED-DRIFT ${at(3)} DS-PAIR default`, sum(await exec(project({ [PAGE]: page(noRecord) }), 'check')));
  }

  // ---- UI-WEB-456, UI-WEB-248: a name that the nested element may not own is no place of the composite ---------------------------------------------
  {
    // The stylesheet of the link reads `data-x` for every element (a rule outside the scope block), so no sample may declare it; the nested copy
    // of the link in the field below records it all the same, being no instance judged by the sample of the link.
    const css = (blocked) => ({ [CSS('link')]: blocked ? '.link[data-x] { }\n' : '.link { }\n' });
    const copy = (x) => fieldSample(`<a data-ds="DS-LINK@1" class="link" href="/n" data-x="${x}" data-ds-attr="href data-x">Go</a>`);
    const inst = (x, h) => fieldInst(`<a data-ds="DS-LINK@1" class="link" href="${h}" data-x="${x}" data-ds-attr="href data-x">Go</a>`);
    const open = project({ ...css(false), [SAMPLE('field')]: copy('1'), [PAGE]: page(inst('2', '/mine')) });
    eq('UI-WEB-453 UI-WEB-247 where no stylesheet reads data-x, both names of the record of the nested copy are places: the own values of both are no drift', CHECK_OK, sum(await exec(open, 'check')));
    const blocked = project({ ...css(true), [SAMPLE('field')]: copy('1'), [PAGE]: page(inst('2', '/mine')) });
    eq('UI-WEB-456 UI-WEB-248 where a stylesheet reads data-x for the link, it is no place of the field: a value of its own there is drift', `1 EMBED-DRIFT ${at(3)} DS-FIELD default`, sum(await exec(blocked, 'check')));
    const same = project({ ...css(true), [SAMPLE('field')]: copy('1'), [PAGE]: page(inst('1', '/mine')) });
    eq('UI-WEB-456 UI-WEB-248 and the href of the same record is still a place: the sample\'s data-x with an own href is no drift, and it is no EMBED-NO-TARGET', CHECK_OK, sum(await exec(same, 'check')));
    await exec(blocked, 'refresh');
    eq('UI-WEB-456 refresh writes the data-x of the sample and keeps both the record and the own href', page(inst('1', '/mine')), read(blocked, PAGE));
  }

  // ---- UI-WEB-453, UI-WEB-249: a nested element that the palette lacks, or whose stylesheets cannot be read, has no place -----------------------------
  {
    // The nested copy holds a text mark as well, so the sample is usable whatever the places are (UI-WEB-334); the instance carries its own href.
    const nestedCopy = (id, href) => `<a data-ds="${id}@1" class="link" href="${href}" data-ds-attr="href" data-ds-text="t">Go</a>`;
    const inField = (files, id) => project({ ...files, [SAMPLE('field')]: fieldSample(nestedCopy(id, '/n')), [PAGE]: page(fieldInst(nestedCopy(id, '/mine'))) });
    const linkOk = '<a data-ds="DS-LINK@1" class="link" href="#">Go</a>\n';
    const DRIFT = `1 EMBED-DRIFT ${at(3)} DS-FIELD default`;
    eq('UI-WEB-453 where the nested element is known and its stylesheets are read, the href of the copy is a place: no drift', CHECK_OK, sum(await exec(inField({}, 'DS-LINK'), 'check')));
    const ghost = inField({}, 'DS-GHOST');
    eq('UI-WEB-453 UI-WEB-248 a nested element that the palette lacks owns nothing: no place, so the own href is EMBED-DRIFT and no EMBED-NO-TARGET', DRIFT, sum(await exec(ghost, 'check')));
    const ghostBefore = read(ghost, PAGE);
    await exec(ghost, 'refresh');
    check('UI-WEB-453 and refresh writes the href of the sample there, as it did before the places existed', read(ghost, PAGE) !== ghostBefore && read(ghost, PAGE).includes('href="/n"') && !read(ghost, PAGE).includes('/mine'), read(ghost, PAGE));
    const unreadable = inField({ [CSS('link')]: '.link { color: red;\n', [SAMPLE('link')]: linkOk }, 'DS-LINK');
    const unreadableCheck = await exec(unreadable, 'check');
    eq('UI-WEB-453 UI-WEB-249 where a stylesheet of the palette cannot be read no name can be verified: no place, the own href is EMBED-DRIFT, and no EMBED-NO-TARGET at the field', JSON.stringify([DRIFT.slice(2)]), JSON.stringify(unreadableCheck.lines.filter((l) => l.includes(' DS-FIELD ') && l.startsWith('EMBED-DRIFT'))));
    check('UI-WEB-453 and no line names a NO-TARGET at the field', !unreadableCheck.lines.some((l) => l.startsWith('EMBED-NO-TARGET') && l.includes(' DS-FIELD ')), JSON.stringify(unreadableCheck.lines));
  }

  // ---- UI-WEB-454, UI-WEB-253: a node of another tag at the place of a nested node is stale, not a place -----------------------------------------------
  {
    const inner = (tag, id) => `<${tag} id="${id}" data-ds-attr="id">x</${tag}>`;
    const nested = (innerNode) => `<a data-ds="DS-LINK@1" class="link" data-ds-attr="href" href="/n">${innerNode}Go</a>`;
    const sampleOf = fieldSample(nested(inner('i', 'a')));
    const same = project({ [SAMPLE('field')]: sampleOf, [PAGE]: page(fieldInst(nested(inner('i', 'q')))) });
    eq('UI-WEB-453 a plain node inside a nested copy is a place of its own: the own id there is no drift', CHECK_OK, sum(await exec(same, 'check')));
    const other = project({ [SAMPLE('field')]: sampleOf, [PAGE]: page(fieldInst(nested(inner('b', 'q')))) });
    eq('UI-WEB-454 an instance that holds another tag at that place is stale: EMBED-DRIFT, and no EMBED-NO-TARGET', `1 EMBED-DRIFT ${at(3)} DS-FIELD default`, sum(await exec(other, 'check')));
    await exec(other, 'refresh');
    eq('UI-WEB-454 refresh rewrites the node of the sample without the id of the stale one: its own value is not moved to another tag', page(fieldInst(nested('<i>x</i>'))), read(other, PAGE));
  }

  // ---- UI-WEB-453, UI-WEB-380, UI-WEB-383: `style` is a place on the root of a nested instance whose element lists custom properties -----------------
  {
    const row = (style) => page(rowInst(chipIn(style)));
    const own = project({ [PAGE]: row('--w: 9') });
    eq('UI-WEB-453 UI-WEB-380 the style of a nested root whose element lists custom properties is a place: an own value is no drift', `${CHECK_OK}|${NO_DRIFT}`, `${sum(await exec(own, 'check'))}|${sum(await exec(own, 'refresh'))}`);
    eq('UI-WEB-453 UI-WEB-251 and so is its absence', CHECK_OK, sum(await exec(project({ [PAGE]: row(null) }), 'check')));
    const bad = project({ [PAGE]: row('color: red') });
    eq('UI-WEB-453 UI-WEB-383 a value of the style that the list of the nested element does not admit is EMBED-STYLE-REFUSED, naming the property', `1 EMBED-STYLE-REFUSED ${at(3)} DS-ROW default color`, sum(await exec(bad, 'check')));
    const badRefresh = project({ [PAGE]: row('color: red') });
    const before = read(badRefresh, PAGE);
    await exec(badRefresh, 'refresh');
    eq('UI-WEB-383 and the instance is left untouched', before, read(badRefresh, PAGE));
    // A copy that records `id` and `style` in a row: the chip lists custom properties or not.
    const copy = '<span data-ds="DS-CHIP@1" class="chip" id="a" style="--w: 1" data-ds-attr="id style">x</span>';
    const mine = copy.replace('id="a"', 'id="b"').replace('--w: 1', '--w: 9');
    const noList = project({ [SAMPLE('chip')]: '<span data-ds="DS-CHIP@1" class="chip">x</span>\n', [SAMPLE('row')]: rowSample(copy), [PAGE]: page(rowInst(mine)) }, {}, { chip: { customProperties: undefined } });
    eq('UI-WEB-456 UI-WEB-380 a nested element that lists no custom properties passes no style through: an own value there is drift, the id is a place', `1 EMBED-DRIFT ${at(3)} DS-ROW default`, sum(await exec(noList, 'check')));
    const keepsId = project({ [SAMPLE('chip')]: '<span data-ds="DS-CHIP@1" class="chip">x</span>\n', [SAMPLE('row')]: rowSample(copy), [PAGE]: page(rowInst(mine.replace('--w: 9', '--w: 1'))) }, {}, { chip: { customProperties: undefined } });
    eq('UI-WEB-456 and the sample\'s style with an own id is no drift', CHECK_OK, sum(await exec(keepsId, 'check')));
    const listed = project({ [SAMPLE('row')]: rowSample(copy), [PAGE]: page(rowInst(mine)) });
    eq('UI-WEB-453 UI-WEB-380 the same copy where the element lists the properties: the own style is a place too', CHECK_OK, sum(await exec(listed, 'check')));
  }

  // ---- UI-WEB-457, UI-WEB-391: the neutral form empties the place, so two states that differ only there are indistinct --------------------------------
  {
    const two = (a, b) => project({ [SAMPLE('field')]: fieldSample(a), [SAMPLE('field', 'loading')]: fieldSample(b) }, { field: ['default', 'loading'] });
    const byValue = await exec(two(ownLink('/a'), ownLink('/b')), 'check');
    eq('UI-WEB-457 UI-WEB-390 two states that differ only in the value of the owned attribute of the nested link are EMBED-STATE-INDISTINCT', JSON.stringify([IND('field', 'loading', 'default', 'loading')]), JSON.parse(indistinct(byValue)).length === 1 ? JSON.stringify(JSON.parse(indistinct(byValue))) : indistinct(byValue));
    eq('UI-WEB-457 and check fails on it', 1, byValue.code);
    const byClass = await exec(two(ownLink('/a'), ownLink('/b').replace('class="link"', 'class="link link-x"')), 'check');
    eq('UI-WEB-457 a change at a place no instance owns, the class of the nested link, makes them distinct', '[]', indistinct(byClass));
    const refreshed = await exec(two(ownLink('/a'), ownLink('/b')), 'refresh');
    eq('UI-WEB-457 refresh reports it as check does', JSON.stringify([IND('field', 'loading', 'default', 'loading')]), indistinct(refreshed));
    // By presence and by place, on copies that hold the record as written (an instance writes the record only where it carries a value).
    const withHref = copyLink(' data-ds-attr="href" href="/a"');
    const byPresence = await exec(two(withHref, copyLink(' data-ds-attr="href"')), 'check');
    eq('UI-WEB-457 UI-WEB-251 two states that differ only in the presence of the attribute are EMBED-STATE-INDISTINCT', JSON.stringify([IND('field', 'loading', 'default', 'loading')]), indistinct(byPresence));
    const byPlace = await exec(two(withHref, copyLink(' href="/a" data-ds-attr="href"').replace('class="link" href="/a"', 'href="/a" class="link"')), 'check');
    eq('UI-WEB-457 UI-WEB-396 the place of the attribute in the start tag stays part of the form: states that differ in it are distinct', '[]', indistinct(byPlace));
    // The same two samples at a mark of an own fill outside a closed fill are distinct: the neutral form keeps that mark (UI-WEB-476).
    const inFill = project({ [SAMPLE('pair')]: pairSample('/a'), [SAMPLE('pair', 'loading')]: pairSample('/b') }, { pair: ['default', 'loading'] });
    eq('UI-WEB-476 UI-WEB-457 the href in the own fill of a box is a mark of the pair that the neutral form keeps: the two states stay distinct', '[]', indistinct(await exec(inFill, 'check')));
  }

  // ---- UI-WEB-455: convert matches a copy that differs from a state only at such an attribute --------------------------------------------------------
  {
    const copyOf = (inner) => page(`<label data-ds="DS-FIELD@1" class="field"><span class="field__name">Name</span>${inner}</label>`);
    // The nested link of the copy is an instance already and carries its own record (a copy that a Designer pasted from a page).
    const withRecord = project({ [PAGE]: copyOf(ownLink('/inbox')) });
    const r = await exec(withRecord, 'convert');
    eq('UI-WEB-455 UI-WEB-254 a copy that differs from the state only at the href of its nested link is converted, and the sample gets no mark', `0 ${SUMMARY(0, 1, 0, 0)}`, summary(r));
    eq('UI-WEB-455 the instance carries its own href and the record of the nested link, as the copy had them', page(fieldInst(ownLink('/inbox'))), read(withRecord, PAGE));
    eq('UI-WEB-455 UI-WEB-255 the sample of the field is the Designer\'s: convert changes none', FIELD, read(withRecord, SAMPLE('field')));
    eq('UI-WEB-455 UI-WEB-256 a check right after convert finds no drift, and refresh writes nothing', `${CHECK_OK}|${NO_DRIFT}`, `${sum(await exec(withRecord, 'check'))}|${sum(await exec(withRecord, 'refresh'))}`);
    eq('UI-WEB-455 UI-WEB-204 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(withRecord, 'convert')));

    // The nested link of the copy is plain markup that holds the attribute: the link is converted first, then the field.
    const plain = project({ [PAGE]: copyOf(copyLink(' href="/inbox"')) });
    const p = await exec(plain, 'convert');
    eq('UI-WEB-455 a copy whose nested link is a copy too is converted with its nested link, both carrying the href', `0 ${SUMMARY(0, 2, 0, 0)}`, summary(p));
    eq('UI-WEB-455 UI-WEB-255 the converted field lists the href in the record of the nested link', page(fieldInst(ownLink('/inbox'))), read(plain, PAGE));
    eq('UI-WEB-455 and it is no drift', CHECK_OK, sum(await exec(plain, 'check')));

    // By presence: the copy has no href at the nested link.
    const absent = project({ [PAGE]: copyOf(nestedLink('')) });
    eq('UI-WEB-455 UI-WEB-254 a copy that lacks the attribute at the nested link matches as well', `0 ${SUMMARY(0, 1, 0, 0)}`, summary(await exec(absent, 'convert')));
    eq('UI-WEB-455 UI-WEB-251 and the instance carries none, with no record', page(fieldInst(nestedLink(''))), read(absent, PAGE));

    // The sample holds an unmarked copy of the link that records an attribute the link does not declare: the nested copy of the page stays a copy
    // (no state of the link matches it), so it holds no record, and convert writes the record of the carried names there (UI-WEB-455, UI-WEB-255).
    const idSample = fieldSample(copyLink(' id="a" data-ds-attr="id"'));
    const recordless = project({ [SAMPLE('field')]: idSample, [PAGE]: copyOf(copyLink(' id="b"')) });
    const rl = await exec(recordless, 'convert');
    eq('UI-WEB-455 UI-WEB-255 a copy that holds the nested node with no record is converted, and the record of the carried names is written there', page(fieldInst(copyLink(' id="b" data-ds-attr="id"'))), read(recordless, PAGE));
    check('UI-WEB-455 and the field is converted whole, its nested link stays the copy it was', rl.lines.some((l) => l.startsWith(`CONVERT-COPY ${at(3)} DS-FIELD default`)), JSON.stringify(rl.lines));
    // The copy of the link in the sample of the field holds a mark and no state, so the second convert still lists it as unmatched (UI-WEB-419).
    const second = await exec(recordless, 'convert');
    eq('UI-WEB-455 UI-WEB-256 the converted copy is no drift, and a second convert converts and marks nothing', `${CHECK_OK}|ui-web-embed: convert 0 elements marked, 0 copies converted, 1 unmatched, 0 ambiguous`, `${sum(await exec(recordless, 'check'))}|${second.lines[second.lines.length - 1]}`);
    // A name of the sample that the nested element may not own is no place, and so no difference that a copy may make (UI-WEB-456).
    const dupSample = fieldSample(copyLink(' id="a" data-ds-attr="id id"'));
    const dupCopy = project({ [SAMPLE('field')]: dupSample, [PAGE]: copyOf(copyLink(' id="b"')) });
    const dupBefore = read(dupCopy, PAGE);
    const dup = await exec(dupCopy, 'convert');
    // The sample holds a copy with a mark and no state (UI-WEB-419), so the field has no usable sample here; the verdict is the same as for any
    // copy of it, and the page stays as written.
    eq('UI-WEB-456 UI-WEB-247 a name listed twice in the record of the nested copy is no place: convert gives exactly these lines and nothing is converted', JSON.stringify([1, [
      `CONVERT-UNMATCHED ${SAMPLE('field')}:1 DS-LINK marks without a state`,
      `CONVERT-UNMATCHED ${at(3)} DS-FIELD sample unusable: an instance in the sample is EMBED-NO-STATE`,
      `CONVERT-UNMATCHED ${at(3)} DS-LINK no state matches; default first differs at line 3: attribute id`,
      SUMMARY(0, 0, 3, 0),
    ]]), JSON.stringify([dup.code, dup.lines]));
    eq('UI-WEB-456 and the page is the same bytes', dupBefore, read(dupCopy, PAGE));

    // A copy whose nested link lists in its record a name that it does not carry as the expansion would write it is no match at that node: the
    // difference is inferred as a slot of the field, as for any other difference inside a nested root (UI-WEB-198), and no own value of it stands.
    const wrongRecord = project({ [PAGE]: copyOf('<a data-ds="DS-LINK@1" class="link" href="/inbox" data-ds-state="default" data-ds-attr="href id">Go</a>') });
    const wr = await exec(wrongRecord, 'convert');
    check('UI-WEB-455 UI-WEB-254 a record at the nested link that is not the record of the carried names is a difference: the field is converted only through an inferred slot mark', wr.lines.some((l) => l.startsWith('CONVERT-MARK') && l.includes(' DS-FIELD default slot ')), JSON.stringify(wr.lines));

    // An attribute that no sample declares owned, at the nested link, is no such place (UI-WEB-254).
    const other = project({ [PAGE]: copyOf(copyLink(' href="/n" data-q="t"')) });
    const o = await exec(other, 'convert');
    check('UI-WEB-455 UI-WEB-254 a nested copy that differs at an attribute that no element declares owned is CONVERT-UNMATCHED with the place attribute data-q', o.code === 1 && o.lines.some((l) => l.startsWith(`CONVERT-UNMATCHED ${at(3)} DS-LINK`) && l.endsWith('attribute data-q')), JSON.stringify(o.lines));
    check('UI-WEB-455 and its href is converted nowhere as an own value of the field', !o.lines.some((l) => l.startsWith('CONVERT-UNMATCHED') && l.endsWith('attribute href')), JSON.stringify(o.lines));

    // A copy that equals the composition of two states (UI-WEB-230) and carries its own href at the nested link matches that set as well (UI-WEB-455).
    const sets = { [SAMPLE('field')]: FIELD, [SAMPLE('field', 'wide')]: fieldSample(ownLink('/n'), 'field field-wide'), [SAMPLE('field', 'dense')]: fieldSample(ownLink('/n'), 'field field-dense') };
    const setCopy = project({ ...sets, [PAGE]: page(`<label data-ds="DS-FIELD@1" class="field field-wide field-dense"><span class="field__name">Name</span>${ownLink('/inbox')}</label>`) }, { field: ['default', 'wide', 'dense'] });
    const sc = await exec(setCopy, 'convert');
    check('UI-WEB-455 UI-WEB-230 a copy that is the composition of two states and holds its own href at the nested link is converted as that set', sc.code === 0 && sc.lines.some((l) => l.startsWith(`CONVERT-COPY ${at(3)} DS-FIELD`) && l.endsWith('wide,dense')), JSON.stringify(sc.lines));
    check('UI-WEB-455 UI-WEB-256 and the instance of the set carries the href of the copy, with no drift', read(setCopy, PAGE).includes('href="/inbox"') && sum(await exec(setCopy, 'check')) === CHECK_OK, read(setCopy, PAGE));

    // A nested root of a nested root.
    const deep = project({ [PAGE]: page(`<div data-ds="DS-BAR@1" class="bar">${fieldInst(ownLink('/deep'))}</div>`) });
    eq('UI-WEB-455 UI-WEB-453 a copy of the bar that differs at the href of the link in its field is converted', `0 ${SUMMARY(0, 1, 0, 0)}`, summary(await exec(deep, 'convert')));
    eq('UI-WEB-455 and it carries the href of the copy', page(barInst(fieldInst(ownLink('/deep')))), read(deep, PAGE));
    eq('UI-WEB-455 UI-WEB-256 the tree is check-clean', CHECK_OK, sum(await exec(deep, 'check')));
  }

  // ---- UI-WEB-442, UI-WEB-443, UI-WEB-455: the root of a sample that is a closed node and a nested root that records an owned attribute -------------
  {
    const stackOf = (extra) => `<div data-ds="DS-STACK@1" class="stack" variant="wide"${extra}><p>fill</p></div>`;
    const tileOf = (inner) => `<section data-ds="DS-TILE@1" class="tile"><h2 class="tile__h">Mine</h2>${inner}</section>`;
    const closed = ' data-ds-state="default" data-ds-slot="content" data-ds-closed-slot="content"';
    // What the expansion writes for the copy: the instance of the tile, the record of its nested stack and the attribute of its closed slot.
    const converted = page(`<section data-ds="DS-TILE@1" class="tile" data-ds-state="default"><h2 class="tile__h" data-ds-text="t">Mine</h2>${stackOf(`${closed} data-ds-attr="variant"`)}</section>`);
    const copies = {
      'a copy that holds the record and the attribute of the closed slot as the expansion writes them': tileOf(stackOf(`${closed} data-ds-attr="variant"`)),
      'a copy that holds the attribute of the closed slot and no record': tileOf(stackOf(closed)),
      'a copy whose nested stack is a copy as well, with neither': tileOf(stackOf('')),
    };
    for (const [what, copy] of Object.entries(copies)) {
      const root = project({ [PAGE]: page(copy) });
      const sampleBefore = read(root, SAMPLE('tile'));
      const cv = await exec(root, 'convert');
      const inner = what.includes('nested stack is a copy') ? 2 : 1;
      eq(`UI-WEB-442 UI-WEB-455 ${what}: is converted, and no mark is written into the sample`, `0 ${SUMMARY(0, inner, 0, 0)}`, summary(cv));
      eq(`UI-WEB-443 UI-WEB-455 ${what}: the instance carries the own variant of the stack and its record, written as the expansion writes them`, converted, read(root, PAGE));
      eq(`UI-WEB-442 ${what}: the sample of the tile is the same bytes`, sampleBefore, read(root, SAMPLE('tile')));
      eq(`UI-WEB-443 UI-WEB-256 ${what}: check --release finds no drift, and a second convert changes nothing`, `${CHECK_OK}|0 ${SUMMARY(0, 0, 0, 0)}`, `${sum(await exec(root, 'check', '--release'))}|${sum(await exec(root, 'convert'))}`);
    }
  }

  // ---- UI-DSG-100, UI-DSG-101: the text the layer gives the Designer --------------------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const section = style.slice(style.indexOf('<!-- id: embedded -->'));
    check('UI-DSG-100 UI-WEB-453 the text says that the attributes a nested instance outside every fill records in data-ds-attr are owned attributes of every instance of the composite, as inside the fill of a closed slot', /\*\*A composite owns the attributes that a nested instance declares owned\.\*\*/.test(section) && /outside every slot fill, each attribute that the sample records in `data-ds-attr` on that instance, or on a node inside it that its own element declares owned, is an owned attribute of every instance of the composite, by value or by presence, as inside the fill of a closed slot/.test(section));
    check('UI-DSG-100 UI-WEB-453 it says that an instance writes its own value or none, lists the names in the data-ds-attr of that node, and that the value of the sample is no default', /writes its own value \(a link target, an id, a `for`, a variant\) on that node or none, lists the names it carries in the `data-ds-attr` of that node, and the value in the sample is no default/.test(section));
    check('UI-DSG-100 UI-WEB-454 UI-WEB-455 it says that refresh keeps it, check finds no drift, and convert matches a copy that differs only there and keeps CONVERT-UNMATCHED for an undeclared attribute', /`refresh` keeps it, a second `refresh` changes nothing, `check` finds no drift there, and `convert` matches a copy that differs from a state only at such an attribute, by value or by presence, and converts it with its own values; an attribute that no element declares owned stays `CONVERT-UNMATCHED` with the place `attribute <name>`/.test(section));
    check('UI-DSG-100 UI-WEB-456 UI-WEB-337 it says that a node inside the fill of an open slot is no place of the composite and that the refusals judge the nested declaration as before', /A node inside the fill of an open slot belongs to the instance in the fill and is no place of the composite, and the refusals of the bullet "What is refused" judge the declaration of the nested element as before/.test(section));
    check('UI-DSG-101 UI-WEB-457 it says that two states whose samples differ only in the value or presence of such an attribute are EMBED-STATE-INDISTINCT', /two states of the composite whose samples differ only in its value or presence are `EMBED-STATE-INDISTINCT`/.test(section));
    check('UI-WEB-337 the text no longer says that data-ds-attr is never passed through', !/`data-ds-attr` is never passed through/.test(section));
  }

  finish('ui-web-embed owned attributes of a nested instance (the composite owns what a nested instance outside every fill declares owned: refresh, check, the findings, an open fill, the refusals of the nested element, style, the neutral form, convert, the text the Designer reads)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
