// tests/lib/ui-web-embed-owned-attributes-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the key `ownedAttributes` of a passport (facts
// UI-WEB-603 to UI-WEB-610, UI-PAL-40, UI-PAL-41, UI-DSG-144, UI-DSG-145, and the facts they edit, named in the labels): a listed name counts as
// declared on the root of the sample of every state, so `refresh`, `check`, `convert`, a composition, a composite (a nested root and a closed fill)
// and the neutral form treat it as a declared one; a refused name is one line per element and leaves the element without a usable sample. The
// fixture is a project of neutral elements; no Storybook, no browser. The command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const SPEC = (name) => `${DIR(name)}/design/${name}.json`;
const CSS = (name) => `${DIR(name)}/design/${name}.css`;
const PAGE = SAMPLE('page');
const KEY = ['data-do', 'href'];

// The button has three states that differ in a class of the root and in nothing that a listed name touches.
const STATES = ['default', 'primary', 'quiet'];
const cls = (state) => (state === 'default' ? 'btn' : `btn btn--${state}`);
const btnSample = (state, attrs = '') => `<button data-ds="DS-BTN@1" class="${cls(state)}"${attrs}><span class="btn__label">Go</span></button>\n`;
// An unmarked copy of the button in the state `state`, with `attrs` on its root and `inner` on its label.
const copy = (state, attrs = '', inner = '') => `<button data-ds="DS-BTN@1" class="${cls(state)}"${attrs}><span class="btn__label"${inner}>Go</span></button>`;
// An instance as the expansion writes it: the carried names that the sample lacks stand after the record (UI-WEB-252).
const inst = (state, record = '', values = '') => `<button data-ds="DS-BTN@1" class="${cls(state)}" data-ds-state="${state}"${record === '' ? '' : ` data-ds-attr="${record}"`}${values}><span class="btn__label">Go</span></button>`;
const PAGE_SAMPLE = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;

// The bar embeds a button (a nested root of a composite, UI-WEB-453); the box fills nothing itself, the panel fills its slot and closes it.
const barSample = (inner) => `<div data-ds="DS-BAR@1" class="bar">${inner}</div>\n`;
const barInst = (inner) => `<div data-ds="DS-BAR@1" class="bar" data-ds-state="default">${inner}</div>`;
const BOX = '<div data-ds="DS-BOX@1" class="box"><div class="box__body" data-ds-slot="body">Empty</div></div>\n';
const panelSample = (inner) => `<section data-ds="DS-PANEL@1" class="panel"><div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">${inner}</div></div></section>\n`;
const panelInst = (inner) => `<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default"><div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">${inner}</div></div></section>`;

const ELEMENTS = [['btn', 'DS-BTN', STATES], ['bar', 'DS-BAR', ['default']], ['box', 'DS-BOX', ['default']], ['panel', 'DS-PANEL', ['default']], ['page', 'DS-PAGE', ['default']]];

// `extra` maps an element to the keys of its passport, `files` replaces or adds files by repo-relative path.
function project(files = {}, extra = { btn: { ownedAttributes: KEY } }, states = {}, css = {}) {
  const root = tmp('ui-web-embed-owned-attributes');
  const samples = {
    ...Object.fromEntries(STATES.map((s) => [SAMPLE('btn', s), btnSample(s)])),
    [SAMPLE('bar')]: barSample(inst('default', 'data-do', ' data-do="a"')),
    [SAMPLE('box')]: BOX,
    [SAMPLE('panel')]: panelSample(inst('default', 'data-do', ' data-do="a"')),
    [PAGE]: PAGE_SAMPLE(),
  };
  for (const [dir, id, names] of ELEMENTS) {
    const list = states[dir] || names;
    put(root, SPEC(dir), { level: 'base', id, version: 1, sizes: [], variants: [], states: list.map((name) => ({ name, sample: SAMPLE(dir, name) })), events: [], textSlots: [], styles: [CSS(dir)], ...(extra[dir] || {}) });
    put(root, CSS(dir), css[dir] || `.${dir} { }\n`);
  }
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(Object.assign(samples, files))) put(root, rel, content);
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
const sum = (r) => `${r.code} ${r.lines.join('|')}`.replace(/\(\d+ checked, \d+ unmarked[^)]*\)/g, '(N checked, M unmarked)').replace(/, \d+ unchanged\)/g, ', N unchanged)');
const CHECK_OK = '0 ui-web-embed: OK (N checked, M unmarked)';
const NO_DRIFT = '0 ui-web-embed: OK (0 refreshed, N unchanged)';
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const summary = (r) => `${r.code} ${r.lines.filter((l) => l.startsWith('ui-web-embed: convert')).join('|')}`;
const unmatched = (r) => r.lines.filter((l) => l.startsWith('CONVERT-UNMATCHED'));

(async () => {
  // ---- UI-WEB-603, UI-WEB-604, UI-WEB-247, UI-WEB-251: convert writes the record of a listed attribute, in every state ----------------------------
  {
    const root = project({ [PAGE]: PAGE_SAMPLE(copy('default', ' data-do="x"'), copy('primary', ' href="/y" data-do="z"'), copy('quiet', ' href="/q"'), copy('quiet')) });
    eq('UI-WEB-603 UI-WEB-247 UI-WEB-248 a copy of each state that carries a listed name, with no data-ds-attr in a sample, is converted', `0 ${SUMMARY(0, 4, 0, 0)}`, summary(await exec(root, 'convert')));
    const converted = PAGE_SAMPLE(
      inst('default', 'data-do', ' data-do="x"'),
      inst('primary', 'data-do href', ' data-do="z" href="/y"'),
      inst('quiet', 'href', ' href="/q"'),
      inst('quiet'),
    );
    eq('UI-WEB-603 UI-WEB-604 each instance carries its record, the names in the order of the spec', converted, read(root, PAGE));
    eq('UI-WEB-603 UI-WEB-161 check --release finds no drift', CHECK_OK, sum(await exec(root, 'check', '--release')));
    eq('UI-WEB-603 UI-WEB-155 a second refresh changes nothing', NO_DRIFT, sum(await exec(root, 'refresh')));
    eq('UI-WEB-603 UI-WEB-256 and a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(root, 'convert')));
    eq('UI-WEB-603 UI-WEB-255 no tool writes the key into a sample or a spec: the sample is the same bytes', btnSample('primary'), read(root, SAMPLE('btn', 'primary')));
  }

  // ---- UI-WEB-603, UI-WEB-253: an inner element and an unlisted name stay unmatched ------------------------------------------------------------------
  {
    const root = project({ [PAGE]: PAGE_SAMPLE(copy('default', '', ' data-do="x"'), copy('primary', ' title-x="1"')) });
    const r = await exec(root, 'convert', '--dry-run');
    check('UI-WEB-603 a listed name on an inner element is compared as before', unmatched(r).some((l) => /attribute data-do/.test(l)), JSON.stringify(r.lines));
    check('UI-WEB-603 an unlisted name on the root is still unmatched', unmatched(r).some((l) => /attribute title-x/.test(l)), JSON.stringify(r.lines));
  }

  // ---- UI-WEB-603, UI-WEB-253: an instance record naming a listed name is no EMBED-NO-TARGET; refresh writes the record the sample lacks -----------
  {
    const page = PAGE_SAMPLE(inst('default', 'data-do'));
    const r = await exec(project({ [PAGE]: page }), 'refresh');
    check('UI-WEB-253 a listed name that the instance records and does not write is EMBED-NO-TARGET as for a declared one', r.lines.some((l) => /^EMBED-NO-TARGET .* data-do$/.test(l)), JSON.stringify(r.lines));
    const ok = project({ [PAGE]: PAGE_SAMPLE(inst('default', 'data-do', ' data-do="v"'), inst('primary', '', ' href="/h" data-do="w"')) });
    const c = await exec(ok, 'refresh');
    eq('UI-WEB-603 UI-WEB-251 refresh keeps a listed name that the instance records and drops one it does not record', PAGE_SAMPLE(inst('default', 'data-do', ' data-do="v"'), inst('primary')), read(ok, PAGE));
    eq('UI-WEB-603 the run is clean', '0', String(c.code));
  }

  // ---- UI-WEB-604, UI-WEB-610: the key added to samples that already declare names rewrites no byte ----------------------------------------------
  {
    const files = {
      ...Object.fromEntries(STATES.map((s) => [SAMPLE('btn', s), btnSample(s, ' data-ds-attr="href"')])),
      [SAMPLE('bar')]: barSample(inst('default')),
      [SAMPLE('panel')]: panelSample(inst('default')),
      [PAGE]: PAGE_SAMPLE(inst('default', 'href', ' href="/a"'), inst('quiet')),
    };
    const root = project(files, {});
    const before = read(root, PAGE);
    put(root, SPEC('btn'), { ...JSON.parse(read(root, SPEC('btn'))), ownedAttributes: KEY });
    eq('UI-WEB-604 a name in both places is no finding and refresh rewrites no byte', `${NO_DRIFT}|${before}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    eq('UI-WEB-604 UI-WEB-610 and check --release is clean', CHECK_OK, sum(await exec(root, 'check', '--release')));
  }

  // ---- UI-WEB-605, UI-WEB-223: a composition of two states: a listed attribute that states write differently is no conflict ----------------------
  {
    const files = {
      [SAMPLE('btn', 'primary')]: btnSample('primary', ' data-do="p"'),
      [SAMPLE('btn', 'quiet')]: btnSample('quiet', ' data-do="q"'),
      [SAMPLE('bar')]: barSample(inst('default')),
      [SAMPLE('panel')]: panelSample(inst('default')),
      [PAGE]: PAGE_SAMPLE('<button data-ds="DS-BTN@1" class="btn btn--primary btn--quiet" data-do="m" data-ds-state="primary quiet" data-ds-attr="data-do"><span class="btn__label">Go</span></button>'),
    };
    const base = { btn: { ownedAttributes: KEY, base: 'default' } };
    const root = project(files, base);
    eq('UI-WEB-605 the composition of two states that differ at a listed attribute is no conflict, and the instance keeps its own value', NO_DRIFT, sum(await exec(root, 'refresh')));
    eq('UI-WEB-605 check is clean', CHECK_OK, sum(await exec(root, 'check')));
    const without = project(files, { btn: { base: 'default' } });
    const r = await exec(without, 'refresh');
    check('UI-WEB-605 without the key the same states conflict', r.lines.some((l) => l.startsWith('EMBED-STATE-CONFLICT ')), JSON.stringify(r.lines));
    const converted = project({ ...files, [PAGE]: PAGE_SAMPLE(copy('primary', ' data-do="n"').replace('btn btn--primary', 'btn btn--primary btn--quiet')) }, base);
    eq('UI-WEB-605 UI-WEB-239 convert matches the copy of the combination that carries its own value', `0 ${SUMMARY(0, 1, 0, 0)}`, summary(await exec(converted, 'convert')));
  }

  // ---- UI-WEB-453, UI-WEB-603: a listed name of a nested element is a place of the composite, outside a fill and inside a closed one ---------------
  {
    const root = project({
      [PAGE]: PAGE_SAMPLE(barInst(inst('default', 'data-do', ' data-do="mine"')), panelInst(inst('default', 'data-do', ' data-do="own"'))),
    });
    eq('UI-WEB-453 UI-WEB-603 an instance of the composite carries its own value of a listed name of the nested element', CHECK_OK, sum(await exec(root, 'check')));
    const before = read(root, PAGE);
    eq('UI-WEB-453 UI-WEB-430 refresh writes no byte, at a nested root and inside a closed fill', `${NO_DRIFT}|${before}`, `${sum(await exec(root, 'refresh'))}|${read(root, PAGE)}`);
    const conv = project({ [PAGE]: PAGE_SAMPLE(`<div data-ds="DS-BAR@1" class="bar">${copy('default', ' data-do="c"')}</div>`) });
    const r = await exec(conv, 'convert');
    check('UI-WEB-453 UI-WEB-603 convert matches a composite copy that differs only at a listed name of its nested element', r.code === 0 && read(conv, PAGE).includes('data-do="c"') && read(conv, PAGE).includes('data-ds-attr="data-do"'), JSON.stringify(r.lines));
    eq('UI-WEB-453 and check is clean after it', CHECK_OK, sum(await exec(conv, 'check', '--release')));
  }

  // ---- UI-WEB-609, UI-WEB-391, UI-WEB-396, UI-DSG-80: two states that differ only in a listed attribute are indistinct --------------------------------
  {
    const files = {
      [SAMPLE('btn', 'default')]: btnSample('default', ' data-do="a"'),
      [SAMPLE('btn', 'primary')]: btnSample('default'),
      [SAMPLE('btn', 'quiet')]: btnSample('default', ' data-do="c"'),
      [SAMPLE('bar')]: barSample('x'),
      [SAMPLE('panel')]: panelSample('x'),
    };
    const r = await exec(project(files), 'check');
    eq('UI-WEB-609 states that differ only in the value or presence of a listed attribute are EMBED-STATE-INDISTINCT, every pair', ['default primary', 'default quiet', 'primary quiet'].join('|'),
      r.lines.filter((l) => l.startsWith('EMBED-STATE-INDISTINCT')).map((l) => l.split(' ').slice(3).join(' ')).join('|'));
    const plain = await exec(project(files, {}), 'check');
    check('UI-WEB-609 UI-WEB-610 without the key the same states are distinct', !plain.lines.some((l) => l.startsWith('EMBED-STATE-INDISTINCT')), JSON.stringify(plain.lines));
  }

  // ---- UI-WEB-609, UI-WEB-396, UI-WEB-457: an owned attribute that one sample of a pair lacks is no difference, by presence, value or place -------------
  {
    // The verdict of one pair: the start tag attributes after `class` of two states whose roots are otherwise the same.
    const verdict = async (a, b, extra = { btn: { ownedAttributes: KEY } }) => {
      const files = { [SAMPLE('btn', 'default')]: btnSample('default', a), [SAMPLE('btn', 'primary')]: btnSample('default', b), [SAMPLE('bar')]: barSample('x'), [SAMPLE('panel')]: panelSample('x') };
      const r = await exec(project(files, extra, { btn: ['default', 'primary'] }), 'check');
      return r.lines.some((l) => l.startsWith('EMBED-STATE-INDISTINCT')) ? 'indistinct' : 'distinct';
    };
    const declared = ' data-ds-attr="data-do href"';
    for (const [label, a, b] of [
      ['the second listed name alone against nothing', ' href="#"', ''],
      ['a listed name before an unlisted attribute against its absence', ' data-do="a" type="button"', ' type="button"'],
      ['one listed name against the other', ' href="#"', ' data-do="a"'],
      ['a listed name in the middle of the tag against its absence', ' title="t" data-do="a" type="button"', ' title="t" type="button"'],
      ['two names against one in the middle', ' data-do="a" type="button" href="#"', ' type="button" href="/"'],
    ]) {
      eq(`UI-WEB-611 UI-WEB-609 UI-WEB-396 ${label}: indistinct with the key`, 'indistinct', await verdict(a, b));
      eq(`UI-WEB-611 UI-WEB-609 UI-WEB-396 ${label}: the other sample first`, 'indistinct', await verdict(b, a));
      eq(`UI-WEB-611 UI-WEB-609 UI-WEB-396 ${label}: indistinct with the names declared in both samples and no key`, 'indistinct', await verdict(declared + a, declared + b, {}));
    }
    eq('UI-WEB-611 UI-WEB-396 two names that both samples carry at swapped places are distinct', 'distinct', await verdict(' data-do="a" href="#"', ' href="#" data-do="a"'));
    eq('UI-WEB-611 UI-WEB-396 a name that both samples carry on the other side of an unlisted attribute is distinct', 'distinct', await verdict(' data-do="a" type="button"', ' type="button" data-do="a"'));
    eq('UI-WEB-611 UI-WEB-609 the key added over data-ds-attr="href" keeps the pair indistinct', 'indistinct', await verdict(' data-ds-attr="href" href="#"', ' data-ds-attr="href"'));
    eq('UI-WEB-611 UI-WEB-396 an unlisted attribute that one sample lacks is a difference', 'distinct', await verdict(' type="button"', ''));
  }

  // The same at a nested root of a composite: the record names the attribute, one sample writes it after an unlisted one, the other does not.
  {
    const nested = (attrs) => barSample(copy('default', ` data-ds-attr="data-do" title="t"${attrs}`));
    const root = project({ [SAMPLE('bar')]: nested(' data-do="a"'), [SAMPLE('bar', 'primary')]: nested(''), [SAMPLE('panel')]: panelSample('x') }, undefined, { bar: ['default', 'primary'] });
    const r = await exec(root, 'check');
    check('UI-WEB-611 UI-WEB-457 UI-WEB-396 at a nested root an attribute that one sample lacks is no difference, wherever the other writes it', r.lines.some((l) => l.startsWith(`EMBED-STATE-INDISTINCT ${SAMPLE('bar', 'primary')}:1 DS-BAR default primary`)), JSON.stringify(r.lines));
  }

  // The relation is one of pairs and no equivalence of forms: a sample with no owned attribute is indistinct from two samples that are distinct.
  {
    const files = {
      [SAMPLE('btn', 'default')]: btnSample('default', ' data-do="a" href="#"'),
      [SAMPLE('btn', 'primary')]: btnSample('default', ' href="#" data-do="a"'),
      [SAMPLE('btn', 'quiet')]: btnSample('default'),
      [SAMPLE('bar')]: barSample('x'),
      [SAMPLE('panel')]: panelSample('x'),
    };
    const r = await exec(project(files), 'check');
    eq('UI-WEB-611 UI-WEB-609 UI-WEB-390 every indistinct pair is reported and the distinct one is not', 'default quiet|primary quiet',
      r.lines.filter((l) => l.startsWith('EMBED-STATE-INDISTINCT')).map((l) => l.split(' ').slice(3).join(' ')).join('|'));
  }

  // ---- UI-WEB-606, UI-WEB-607, UI-WEB-608, UI-WEB-248, UI-WEB-249: a refused name ---------------------------------------------------------------------
  {
    const css = { btn: '@scope (.btn) to ([data-ds]) { :scope[data-do] { color: red; } }\n' };
    const page = PAGE_SAMPLE(inst('default', 'data-do', ' data-do="x"'), inst('primary'), barInst('x'), copy('quiet', ' data-do="y"'));
    const root = project({ [SAMPLE('bar')]: barSample('x'), [SAMPLE('panel')]: panelSample('x'), [PAGE]: page }, { btn: { ownedAttributes: KEY } }, {}, css);
    const r = await exec(root, 'check');
    const owned = r.lines.filter((l) => l.startsWith('EMBED-OWNED-REFUSED'));
    eq('UI-WEB-606 UI-WEB-607 one line per element, at the spec, whatever its states', 1, owned.length);
    check('UI-WEB-606 the line names the spec, the element and the reason of UI-WEB-264 with the blocking stylesheet', owned[0] !== undefined && owned[0].startsWith(`EMBED-OWNED-REFUSED ${SPEC('btn')} DS-BTN owned attribute "data-do" is read for DS-BTN by ${CSS('btn')}: selector `), owned[0]);
    eq('UI-WEB-607 the finding fails the run with exit 1 and no OK line', '1|false', `${r.code}|${r.lines.some((l) => l.startsWith('ui-web-embed: OK'))}`);
    eq('UI-WEB-608 every instance of the element is EMBED-SOURCE-UNPARSABLE', 2, r.lines.filter((l) => l.startsWith('EMBED-SOURCE-UNPARSABLE') && l.includes(' DS-BTN ') && l.includes('is read for DS-BTN')).length);
    await exec(root, 'refresh');
    eq('UI-WEB-608 UI-WEB-607 refresh leaves the instances and the spec as they are', page, read(root, PAGE));
    const conv = await exec(root, 'convert', '--dry-run');
    check('UI-WEB-608 a copy is CONVERT-UNMATCHED with sample unusable and the reason', unmatched(conv).some((l) => /sample unusable: owned attribute "data-do" is read for DS-BTN/.test(l)), JSON.stringify(conv.lines));

    // Elements that no sample embeds and that hold no sample are judged too, and `--only` narrows nothing.
    const bare = project({ [SAMPLE('bar')]: barSample('x'), [SAMPLE('panel')]: panelSample('x') }, { box: { ownedAttributes: ['class'] } });
    const b = await exec(bare, 'check', '--only', 'DS-PAGE');
    eq('UI-WEB-607 UI-WEB-248 an element that no sample embeds is judged, whatever --only selects', `EMBED-OWNED-REFUSED ${SPEC('box')} DS-BOX owned attribute "class" is refused for DS-BOX: class is never owned by an instance`,
      b.lines.filter((l) => l.startsWith('EMBED-OWNED-REFUSED')).join('|'));
    const first = project({ [SAMPLE('bar')]: barSample('x'), [SAMPLE('panel')]: panelSample('x') }, { btn: { ownedAttributes: ['href', 'hidden', 'class'] } });
    const f = await exec(first, 'check');
    check('UI-WEB-606 the reason is that of the first refused name of the list', f.lines.some((l) => /EMBED-OWNED-REFUSED .* DS-BTN owned attribute "hidden" /.test(l)), JSON.stringify(f.lines));

    // A sample that itself declares a refused name keeps its own finding beside the one of the spec.
    const both = project({ [SAMPLE('btn', 'primary')]: btnSample('primary', ' data-ds-attr="class"'), [SAMPLE('bar')]: barSample('x'), [SAMPLE('panel')]: panelSample('x') }, { btn: { ownedAttributes: ['hidden'] } });
    const bo = await exec(both, 'check');
    check('UI-WEB-607 UI-WEB-370 the sample keeps its own finding', bo.lines.some((l) => l.startsWith(`EMBED-SOURCE-UNPARSABLE ${SAMPLE('btn', 'primary')}:1 DS-BTN primary `) && l.includes('"class"')), JSON.stringify(bo.lines));
    check('UI-WEB-607 and the spec has its line', bo.lines.some((l) => l.startsWith(`EMBED-OWNED-REFUSED ${SPEC('btn')} DS-BTN `)), JSON.stringify(bo.lines));
  }

  // ---- UI-WEB-606, UI-WEB-603, UI-WEB-380, UI-WEB-382: `style` of the list is admitted only with custom properties, and its values are judged ----------
  {
    const quiet = { [SAMPLE('bar')]: barSample('x'), [SAMPLE('panel')]: panelSample('x') };
    const refused = await exec(project(quiet, { btn: { ownedAttributes: ['style'] } }), 'check');
    check('UI-WEB-606 UI-WEB-380 style without a list of custom properties is refused', refused.lines.some((l) => l.startsWith(`EMBED-OWNED-REFUSED ${SPEC('btn')} DS-BTN `) && l.includes('style')), JSON.stringify(refused.lines));
    const key = { btn: { ownedAttributes: ['style'], customProperties: ['--w'] } };
    const admitted = project({ ...quiet, [PAGE]: PAGE_SAMPLE(copy('default', ' style="--w: 1"')) }, key);
    eq('UI-WEB-603 style of the list is admitted with custom properties, and convert records it', `0 ${SUMMARY(0, 1, 0, 0)}`, summary(await exec(admitted, 'convert')));
    eq('UI-WEB-603 check is clean', CHECK_OK, sum(await exec(admitted, 'check')));
    const bad = await exec(project({ ...quiet, [SAMPLE('btn', 'quiet')]: btnSample('quiet', ' style="color: red"') }, key), 'check');
    check('UI-WEB-607 UI-WEB-382 the style value of a state sample with no data-ds-attr is judged', bad.lines.some((l) => l.startsWith(`EMBED-SOURCE-UNPARSABLE ${SAMPLE('btn', 'quiet')}:1 DS-BTN quiet `) && l.includes('color')), JSON.stringify(bad.lines));
  }

  // ---- UI-PAL-41, UI-WEB-249, UI-WEB-374: not inherited, and a stylesheet is read for the key alone -----------------------------------------------------
  {
    const extra = { btn: { ownedAttributes: KEY }, box: { extends: 'DS-BTN@1' } };
    const root = project({ [SAMPLE('bar')]: barSample('x'), [SAMPLE('panel')]: panelSample('x'), [PAGE]: PAGE_SAMPLE() }, extra, {}, { bar: '.bar[href] { }\n' });
    const r = await exec(root, 'check');
    eq('UI-WEB-249 UI-WEB-374 with no declaration in any sample, the stylesheets are read for the list: a global read refuses the name', 1, r.lines.filter((l) => l.startsWith(`EMBED-OWNED-REFUSED ${SPEC('btn')} DS-BTN owned attribute "href" is read`)).length);
    check('UI-PAL-41 an element that extends the listing one owns none of its names', !r.lines.some((l) => l.includes('DS-BOX')), JSON.stringify(r.lines));
  }

  // ---- UI-DSG-144, UI-DSG-145: the text the layer gives the Designer ------------------------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    check('UI-DSG-144 the text names both ways and says when to use which', /In the passport of the element, `"ownedAttributes": \["data-do", "href"\]`/.test(style) && /use it for an attribute of the root that every state may carry/.test(style) && /use it for one state, or for an inner element/.test(style));
    check('UI-DSG-144 it says that a listed attribute is no change between two states and what a sample that writes a listed name undeclared does', /two states whose only own change is an attribute that the passport lists are `EMBED-STATE-INDISTINCT`/.test(style) && /After adding the name and before you run `refresh`, write it into the `data-ds-attr` of every instance that must keep it/.test(style));
    check('UI-DSG-145 it says how EMBED-OWNED-REFUSED is cleared', /`EMBED-OWNED-REFUSED <spec> <ID> <reason>`/.test(style) && /Clear it by removing the name from `ownedAttributes`, or by making the attribute a state/.test(style) && /each instance of the element is `EMBED-SOURCE-UNPARSABLE` and each copy `sample unusable`/.test(style));
  }

  finish('ui-web-embed attributes listed in ownedAttributes of a passport (convert, refresh, check, composition, composite and closed fill, indistinct states, refusals)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
