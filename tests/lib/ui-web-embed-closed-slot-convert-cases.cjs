// tests/lib/ui-web-embed-closed-slot-convert-cases.cjs -- the cases of tests/ui-web-embed.test.sh for `convert` over a copy at a closed slot (facts
// UI-WEB-442 to UI-WEB-447, UI-DSG-96, and the facts they edit, named in the label of each case: UI-WEB-194, UI-WEB-404, UI-WEB-418, UI-WEB-429,
// UI-WEB-434, UI-DSG-84): where the expansion of a state writes `data-ds-closed-slot` and the records of the nested instances (at the closed node and at
// the marks inside its fill), a copy matches with them and without them, the instance `convert` writes carries them as the expansion writes them,
// and any other difference inside the closed fill still keeps the copy from matching. The fixture is a project of neutral elements (a panel that
// closes the slot of the box it embeds, a shell that embeds a panel, an outer element that embeds a shell, a tip and a link that own attributes,
// a page); no Storybook, no browser. The command runs in process. Node core only.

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

const panel = (inner) => `<section data-ds="DS-PANEL@1" class="panel">\n${inner}\n</section>\n`;
const BOX = '<div data-ds="DS-BOX@1" class="box"><span class="box__label" data-ds-text="label">Box</span><div class="box__body" data-ds-slot="body">Empty</div></div>\n';
const TIP = '<a data-ds="DS-TIP@1" class="tip" data-ds-attr="data-x" data-x="none">Tip</a>\n';
const LINK = '<a data-ds="DS-LINK@1" class="link" href="#" title="Go" data-ds-text="title@title">Link</a>\n';
// The expansion of an instance of the box, closed or not at its slot (the form `refresh` writes).
const box = (label, body, attr = '') => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label" data-ds-text="label">${label}</span><div class="box__body" data-ds-slot="body"${attr}>${body}</div></div>`;
const CLOSED = ' data-ds-closed-slot="body"';
const closedBox = (label, body) => box(label, body, CLOSED);
const tip = (v) => `<a data-ds="DS-TIP@1" class="tip" data-x="${v}" data-ds-state="default" data-ds-attr="data-x">Tip</a>`;
const link = (v) => `<a data-ds="DS-LINK@1" class="link" href="#" title="${v}" data-ds-state="default" data-ds-text="title@title">Link</a>`;
// The copies the same markup comes from: no `data-ds-state`, no record.
const bareBox = (label, body) => `<div data-ds="DS-BOX@1" class="box"><span class="box__label">${label}</span><div class="box__body">${body}</div></div>`;
const bareTip = (v) => `<a data-ds="DS-TIP@1" class="tip" data-x="${v}">Tip</a>`;
const bareLink = (v) => `<a data-ds="DS-LINK@1" class="link" href="#" title="${v}">Link</a>`;
const onPage = (inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  ${inner}\n</main>\n`;
const copyPanel = (inner) => `<section data-ds="DS-PANEL@1" class="panel">\n  ${inner}\n</section>`;
const instPanel = (state, inner) => `<section data-ds="DS-PANEL@1" class="panel" data-ds-state="${state}">\n  ${inner}\n</section>`;

function passport(id, dir, states) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}

// `elements` maps a name to {id, samples: {state: text}}; the box, the page and every element in `elements` get a passport.
function project(elements, files = {}) {
  const root = tmp('ui-web-embed-closed-slot-convert');
  const all = Object.assign({ box: { id: 'DS-BOX', samples: { default: BOX } }, page: { id: 'DS-PAGE', samples: { default: '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n' } } }, elements);
  for (const [name, el] of Object.entries(all)) {
    put(root, `${DIR(name)}/design/${name}.json`, passport(el.id, DIR(name), Object.keys(el.samples)));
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
const copies = (r) => r.lines.filter((l) => l.startsWith('CONVERT-COPY')).map((l) => l.split(' ').slice(2).join(' ')).join('|');
const unmatched = (r) => r.lines.filter((l) => l.startsWith('CONVERT-UNMATCHED'));
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const CLEAN = (r) => /^0 ui-web-embed: OK \(\d+ checked, 0 unmarked\)$/.test(sum(r));
const closedAttr = 'attribute data-ds-closed-slot';

(async () => {
  // Two states of the panel that differ by the fill of the closed slot: a copy is told to be one of them by the fill, never by a slot mark inferred.
  const panelStates = { default: panel(`  ${closedBox('Box', 'A')}`), loading: panel(`  ${closedBox('Box', 'B')}`) };
  const panelEl = { panel: { id: 'DS-PANEL', samples: panelStates } };

  // ---- UI-WEB-442, UI-WEB-194, UI-WEB-404: the attribute is no difference, and the instance carries it --------------------------------------------------
  {
    const written = onPage(`${instPanel('loading', closedBox('Heading', 'B'))}`);
    for (const [what, copy] of [
      ['the instance of the box without the attribute', box('Heading', 'B')],
      ['a copy of the box, converted first, without the attribute', bareBox('Heading', 'B')],
      ['the instance of the box that already holds the attribute', closedBox('Heading', 'B')],
    ]) {
      const root = project(panelEl, { [PAGE]: onPage(copyPanel(copy)) });
      const out = await exec(root, 'convert');
      const unm = unmatched(out);
      check(`UI-WEB-442 UI-WEB-194 a copy of the panel with ${what} at the closed slot matches the state of its fill`, unm.length === 0 && /DS-PANEL loading/.test(copies(out)), JSON.stringify(out.lines));
      eq(`UI-WEB-442 UI-WEB-404 the instance written for ${what} carries the attribute exactly as the expansion writes it, after the record, and no mark is inferred`, `${written}|0 ${SUMMARY(0, copy.startsWith('<div data-ds="DS-BOX@1" class="box">') ? 2 : 1, 0, 0)}`, `${read(root, PAGE)}|${out.code} ${out.lines.filter((l) => l.startsWith('ui-web-embed: convert')).join('|')}`);
      eq(`UI-WEB-445 UI-WEB-442 the tree is clean for check and check --release, refresh writes nothing, and a second convert changes nothing (${what})`, `true|true|0 ui-web-embed: OK (0 refreshed, 3 unchanged)|0 ${SUMMARY(0, 0, 0, 0)}`, `${CLEAN(await exec(root, 'check'))}|${CLEAN(await exec(root, 'check', '--release'))}|${sum(await exec(root, 'refresh'))}|${sum(await exec(root, 'convert'))}`);
    }
    // A copy that matched before, with the attribute and the records, gives the same bytes as the copy without them (UI-WEB-447).
    const a = project(panelEl, { [PAGE]: onPage(copyPanel(closedBox('Heading', 'B'))) });
    const b = project(panelEl, { [PAGE]: onPage(copyPanel(bareBox('Heading', 'B'))) });
    await exec(a, 'convert');
    await exec(b, 'convert');
    eq('UI-WEB-447 UI-WEB-442 a copy that holds the attribute and the records as the expansion writes them is converted to the same instance as one that holds none', read(a, PAGE), read(b, PAGE));
    // The attribute written with another name is no difference that is forgiven: the tag differs from what the expansion writes.
    const other = project(panelEl, { [PAGE]: onPage(copyPanel(box('Heading', 'B', ' data-ds-closed-slot="other"'))) });
    const o = await exec(other, 'convert');
    check('UI-WEB-442 UI-WEB-444 an attribute at the closed node that the expansion does not write as written is a difference: the copy stays unmatched', unmatched(o).some((l) => l.includes('DS-PANEL no state matches') && l.endsWith(closedAttr)) && !read(other, PAGE).includes('data-ds-state="loading"'), JSON.stringify(o.lines));
    // The attribute at a node where the expansion does not write it is a difference as before (UI-WEB-447).
    const elsewhere = project(panelEl, { [PAGE]: onPage(copyPanel(box('Heading', 'B', CLOSED).replace('<span class="box__label"', '<span class="box__label" data-ds-closed-slot="label"'))) });
    const e = await exec(elsewhere, 'convert');
    check('UI-WEB-447 UI-WEB-404 the attribute on a node that the expansion does not write it on keeps the copy from matching', unmatched(e).some((l) => l.endsWith(closedAttr)), JSON.stringify(e.lines));
  }

  // ---- UI-WEB-443: the records at the closed node and at the marks inside the fill --------------------------------------------------------------------
  {
    const fill = (t, l, inner) => `${box(inner, 'in')}${tip(t)}${link(l)}`;
    const states = { default: panel(`  ${closedBox('Box', fill('d', 'Panel', 'Inner'))}`), loading: panel(`  ${closedBox('Box', 'other')}`) };
    const els = { panel: { id: 'DS-PANEL', samples: states }, tip: { id: 'DS-TIP', samples: { default: TIP } }, link: { id: 'DS-LINK', samples: { default: LINK } } };
    const full = closedBox('Heading', fill('mine', 'Mine', 'Inner'));
    const expected = onPage(instPanel('default', full));
    const variants = {
      'copies of every nested element': bareBox('Heading', `${bareBox('Inner', 'in')}${bareTip('mine')}${bareLink('Mine')}`),
      'the records as the expansion writes them': full,
      'no record of the owned attribute': full.replace(' data-ds-attr="data-x"', ''),
      'no record of the text-valued attribute': full.replace(' data-ds-text="title@title"', ''),
      'no record of the text of the nested box': full.replace('<span class="box__label" data-ds-text="label">Inner', '<span class="box__label">Inner'),
      'no record of the slot of the nested box': full.replace('<div class="box__body" data-ds-slot="body">in', '<div class="box__body">in'),
    };
    for (const [what, copy] of Object.entries(variants)) {
      const root = project(els, { [PAGE]: onPage(copyPanel(copy)) });
      const out = await exec(root, 'convert');
      check(`UI-WEB-443 UI-WEB-434 a copy with ${what} matches the state, and nothing is unmatched`, unmatched(out).length === 0 && /DS-PANEL default/.test(copies(out)), JSON.stringify(out.lines));
      eq(`UI-WEB-443 UI-WEB-434 the instance for a copy with ${what} holds the records the expansion writes, with the values of the copy at the marks`, expected, read(root, PAGE));
      eq(`UI-WEB-445 UI-WEB-443 and it passes check and check --release, and refresh writes nothing (${what})`, 'true|true|true', `${CLEAN(await exec(root, 'check'))}|${CLEAN(await exec(root, 'check', '--release'))}|${(await exec(root, 'refresh')).lines.some((l) => l.includes('(0 refreshed'))}`);
    }
    // A record held with another value than the expansion writes is a difference (UI-WEB-444).
    const wrong = project(els, { [PAGE]: onPage(copyPanel(full.replace('data-ds-text="title@title"', 'data-ds-text="other@title"'))) });
    const w = await exec(wrong, 'convert');
    check('UI-WEB-443 UI-WEB-444 a record at a mark that is not the one the expansion writes keeps the copy from matching', unmatched(w).some((l) => l.includes('DS-PANEL no state matches') && l.endsWith('attribute data-ds-text')), JSON.stringify(w.lines));
    const wrongAttr = project(els, { [PAGE]: onPage(copyPanel(full.replace('data-ds-attr="data-x"', 'data-ds-attr="data-y"'))) });
    const wa = await exec(wrongAttr, 'convert');
    check('UI-WEB-443 UI-WEB-444 a record of the owned attributes that does not name what the copy carries keeps the copy from matching', unmatched(wa).some((l) => l.includes('DS-PANEL no state matches')), JSON.stringify(wa.lines));
  }

  // ---- UI-WEB-444: any other difference inside the closed fill, outside its marks ---------------------------------------------------------------------
  {
    // Two states that differ by the fill, so that no slot mark is inferred for a copy (it is aligned with both): the copy stays unmatched and the
    // reason names the first difference, which is the one in the fill and never the attribute that the expansion writes.
    const els = { panel: { id: 'DS-PANEL', samples: { default: panel(`  ${closedBox('Box', '<b class="bold">x</b>')}`), loading: panel(`  ${closedBox('Box', '<b class="bold">y</b>')}`) } } };
    const cases = {
      'a node': ['<b class="bold">x</b><i>z</i>', 'element i'],
      'a tag': ['<u class="bold">x</u>', 'element u'],
      'an attribute that no declaration owns': ['<b class="bold" title="t">x</b>', 'attribute title'],
      'a text': ['<b class="bold">x</b>z', 'text'],
    };
    for (const [what, [fillText, place]] of Object.entries(cases)) {
      for (const [how, outer] of [['without the attribute and the records', (f) => box('Heading', f)], ['with the attribute and the records', (f) => closedBox('Heading', f)]]) {
        const root = project(els, { [PAGE]: onPage(copyPanel(outer(fillText))) });
        const before = read(root, PAGE);
        const out = await exec(root, 'convert');
        const line = unmatched(out).find((l) => l.includes('DS-PANEL no state matches')) || '';
        check(`UI-WEB-444 UI-WEB-442 ${what} inside the closed fill, ${how}, keeps the copy unmatched, and the reason names that difference`, line.endsWith(`: ${place}`) && read(root, PAGE) === before, JSON.stringify(out.lines));
      }
    }
  }

  // ---- UI-WEB-446: the closed slot is in the sample of an element nested in the element, at any depth -----------------------------------------------------
  {
    const shell = (state, inner) => `<div data-ds="DS-SHELL@1" class="shell">\n${inner}\n</div>\n`;
    // The samples hold the expansion of the instances they embed, as `refresh` writes it.
    const seed = project({
      panel: { id: 'DS-PANEL', samples: panelStates },
      shell: { id: 'DS-SHELL', samples: { default: shell('default', instPanel('default', closedBox('Box', 'A'))), loading: shell('loading', instPanel('loading', closedBox('Box', 'B'))) } },
      outer: { id: 'DS-OUTER', samples: { default: '<div data-ds="DS-OUTER@1" class="outer">\n<div data-ds="DS-SHELL@1" class="shell" data-ds-state="default">\nX\n</div>\n</div>\n' } },
    });
    await exec(seed, 'refresh');
    const shellSamples = { default: read(seed, SAMPLE('shell')), loading: read(seed, SAMPLE('shell', 'loading')) };
    const outerSample = read(seed, SAMPLE('outer'));
    const els = {
      panel: { id: 'DS-PANEL', samples: panelStates },
      shell: { id: 'DS-SHELL', samples: shellSamples },
      outer: { id: 'DS-OUTER', samples: { default: outerSample } },
    };
    const stripped = (t) => t.replace(/ data-ds-state="[^"]*"/g, '').replace(/ data-ds-closed-slot="body"/g, '').replace(/ data-ds-slot="body"/g, '').replace(/ data-ds-text="label"/g, '');
    // A copy of the shell: the bare copy of the panel in it is converted first, and then the shell is compared with the expansion of its state.
    const shellCopy = stripped(shellSamples.loading).replace(/<div data-ds="DS-SHELL@1" class="shell">/, '<div data-ds="DS-SHELL@1" class="shell">').replace('>Box<', '>Heading<');
    const root = project(els, { [PAGE]: onPage(shellCopy.trim()) });
    const out = await exec(root, 'convert');
    check('UI-WEB-446 UI-WEB-442 a copy of the shell, whose nested panel closes a slot in its own sample, matches the state of its fill and no copy is unmatched', unmatched(out).length === 0 && /DS-SHELL loading/.test(copies(out)) && /DS-PANEL loading/.test(copies(out)) && /DS-BOX default/.test(copies(out)), JSON.stringify(out.lines));
    const text = read(root, PAGE);
    check('UI-WEB-446 UI-WEB-443 the instance of the shell and the instances nested in it carry the attribute and the records as the expansion writes them', text.includes(`data-ds-state="loading"`) && text.includes('data-ds-slot="body" data-ds-closed-slot="body">B</div>') && text.includes('data-ds-text="label">Heading</span>'), text);
    eq('UI-WEB-446 UI-WEB-445 the tree is clean for check and check --release, and refresh writes nothing', 'true|true|true', `${CLEAN(await exec(root, 'check'))}|${CLEAN(await exec(root, 'check', '--release'))}|${(await exec(root, 'refresh')).lines.some((l) => l.includes('(0 refreshed'))}`);
    const again = await exec(root, 'convert');
    eq('UI-WEB-446 UI-WEB-193 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(again));
    // At depth three: the outer element nests the shell, which nests the panel.
    const outerCopy = `<div data-ds="DS-OUTER@1" class="outer">\n${stripped(shellSamples.default).trim().replace('>Box<', '>Heading<')}\n</div>`;
    const deep = project(els, { [PAGE]: onPage(outerCopy) });
    const d = await exec(deep, 'convert');
    check('UI-WEB-446 UI-WEB-442 the same holds one level deeper: a copy of the outer element, which nests the shell, which nests the panel, is converted', unmatched(d).length === 0 && /DS-OUTER default/.test(copies(d)) && /DS-SHELL default/.test(copies(d)), JSON.stringify(d.lines));
    eq('UI-WEB-446 UI-WEB-445 and its tree is clean for check and check --release', 'true|true', `${CLEAN(await exec(deep, 'check'))}|${CLEAN(await exec(deep, 'check', '--release'))}`);
    // Another difference in the fill of the nested panel keeps the copy of the shell from matching (UI-WEB-444).
    const bad = project(els, { [PAGE]: onPage(shellCopy.trim().replace('>B</div>', '>B<i>x</i></div>')) });
    const b = await exec(bad, 'convert');
    check('UI-WEB-446 UI-WEB-444 a difference inside the fill of the nested panel keeps the copy of the shell from matching it', !read(bad, PAGE).includes('<div data-ds="DS-SHELL@1" class="shell" data-ds-state'), JSON.stringify(b.lines));
  }

  // ---- UI-WEB-427, UI-WEB-445: the markup around the element in a sample file is judged as a screen is ---------------------------------------------------
  {
    // The sample of the page holds, after its own element, an instance of the panel: the expansion writes the attribute at the closed node, which is
    // where `convert` writes it for a copy there, so check and check --release find no EMBED-CLOSED-SLOT.
    const around = (inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n${inner}\n`;
    const ok = project(panelEl, { [SAMPLE('page')]: around(instPanel('loading', closedBox('Heading', 'B'))) });
    eq('UI-WEB-427 UI-WEB-445 an instance that stands in a sample file outside its own element carries the attribute where its expansion writes it: no EMBED-CLOSED-SLOT', 'true|true', `${CLEAN(await exec(ok, 'check'))}|${CLEAN(await exec(ok, 'check', '--release'))}`);
    const copyAround = project(panelEl, { [SAMPLE('page')]: around(copyPanel(bareBox('Heading', 'B'))) });
    await exec(copyAround, 'convert');
    eq('UI-WEB-427 UI-WEB-442 and a copy there is converted to that instance, which check and check --release accept', 'true|true', `${CLEAN(await exec(copyAround, 'check'))}|${CLEAN(await exec(copyAround, 'check', '--release'))}`);
    // A node there that no expansion writes it at stays refused: on the record of a nested instance of another sample.
    const bad = project(panelEl, { [SAMPLE('page')]: around(instPanel('loading', closedBox('Heading', 'B')).replace('<span class="box__label"', '<span data-ds-closed-slot="label" class="box__label"')) });
    check('UI-WEB-427 UI-WEB-444 an attribute there at a node that the expansion of the instance does not write it at is still refused as outside a passed-through place', (await exec(bad, 'check')).lines.some((l) => l.startsWith('EMBED-CLOSED-SLOT') && l.endsWith('outside a passed-through place')));
  }

  // ---- UI-WEB-445, UI-WEB-212, UI-WEB-399: a copy in the closed fill of an instance is placed in the sample of its element ----------------------------------
  {
    const els = { panel: { id: 'DS-PANEL', samples: { default: panel(`  ${closedBox('Box', bareTip('d'))}`) } }, tip: { id: 'DS-TIP', samples: { default: TIP } } };
    const inst = onPage(instPanel('default', closedBox('Box', bareTip('d'))));
    const root = project(els, { [PAGE]: inst });
    const out = await exec(root, 'convert');
    eq('UI-WEB-445 UI-WEB-212 a copy in the closed fill of an instance is neither converted nor reported there, and the instance stays as written', `${inst}|true|false`, `${read(root, PAGE)}|${out.lines.some((l) => l.startsWith('CONVERT-COPY') && l.includes(`${PAGE}:`)) === false}|${out.lines.some((l) => l.startsWith('CONVERT-UNMATCHED') && l.includes(`${PAGE}:`))}`);
    check('UI-WEB-445 UI-WEB-399 it is converted in the sample of the element, where the fill is the element\'s own markup', out.lines.some((l) => l.startsWith('CONVERT-COPY') && l.includes(`${SAMPLE('panel')}:`) && l.endsWith('DS-TIP default')) && read(root, SAMPLE('panel')).includes('data-ds-state="default" data-ds-attr="data-x">Tip</a>'), JSON.stringify(out.lines));
    await exec(root, 'refresh');
    await exec(root, 'refresh');
    check('UI-WEB-445 and refresh reaches the instance, which holds the instance of the tip in its fill and which check and check --release then accept', read(root, PAGE).includes('<a data-ds="DS-TIP@1" class="tip" data-ds-state="default"') && CLEAN(await exec(root, 'check')) && CLEAN(await exec(root, 'check', '--release')));
    // A copy in the same place of a sample of its own element, not an expansion, is converted there as before.
    const own = project(els);
    const o = await exec(own, 'convert');
    check('UI-WEB-445 a copy in the closed fill written in the sample of the element itself is converted', o.lines.some((l) => l.startsWith('CONVERT-COPY') && l.endsWith('DS-TIP default')), JSON.stringify(o.lines));
  }

  // ---- UI-DSG-96: the text the layer gives the Designer ---------------------------------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const section = style.slice(style.indexOf('<!-- id: embedded -->'));
    check('UI-DSG-96 UI-WEB-442 UI-WEB-443 the text says that the attribute and the records that the expansion writes at the closed node and inside its fill are no difference, a copy matching with them and without them, and that the instance carries them as the expansion writes them', /the attribute and the records that the expansion writes at the closed node and inside its fill \(the `data-ds-slot` record, and the `data-ds-text`, `data-ds-slot` and `data-ds-attr` records of the nested instances at the marks\) are no difference either: a copy matches with them and without them, and the instance that `convert` writes carries them as the expansion writes them/.test(section));
    check('UI-DSG-96 UI-WEB-446 it says that this holds at the closed slot of the element or of an element nested in it, at any depth', /at the closed slot of the element or of an element nested in it, at any depth/.test(section));
    check('UI-DSG-96 UI-WEB-444 it says that any other difference inside a closed fill keeps the copy from matching as it stands', /any other difference inside a closed fill keeps it from matching as it stands/.test(section));
    check('UI-DSG-84 UI-WEB-404 it says that convert writes the attribute into no sample and leaves an existing one as written', /no command writes the attribute into a sample for you, and `convert` leaves an existing one as written/.test(section));
  }

  finish('ui-web-embed convert at a closed slot (a copy matches with and without the attribute and the records the expansion writes at the closed node and inside its fill, the instance carries them, any other difference in the fill keeps the copy unmatched, the slot closed in the sample of a nested element at any depth, the text the Designer reads)');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
