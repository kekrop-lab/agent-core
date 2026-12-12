// tests/lib/ui-web-embed-drop-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the palette key `dropStates` (facts UI-WEB-441, UI-PAL-22,
// UI-PAL-24, UI-PAL-26, UI-PAL-27, and the facts they edit, named in the label of each case: UI-PAL-6, UI-WEB-181, UI-WEB-390): an instance that
// names a state its element drops is `EMBED-UNKNOWN-STATE`, alone or in a combination, and is left untouched by `check` and `refresh`; the
// states that `EMBED-STATE-INDISTINCT` pairs are the resolved ones. The fixture is a project of neutral elements (a panel, a derived element that
// drops a state, an element that extends that one, a page); no Storybook, no browser. The command runs in process. Node core only.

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

// The sample of a state of an element: the root with its class and a text that tells the state.
const sample = (id, cls, text) => `<section data-ds="${id}@1" class="${cls}">${text}</section>\n`;
// The panel: `default` and `hover` differ only in a text that an instance owns (a text mark), so they are indistinct; `loading` differs in a class.
const PANEL = {
  default: sample('DS-PANEL', 'panel', '<h2 data-ds-text="title">One</h2>'),
  hover: sample('DS-PANEL', 'panel', '<h2 data-ds-text="title">Two</h2>'),
  loading: sample('DS-PANEL', 'panel panel--loading', '<h2 data-ds-text="title">One</h2>'),
};

function passport(id, dir, states, extra) {
  return {
    level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })),
    events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`], ...extra,
  };
}

// A project of the panel (three states), TALL (extends it, drops `hover` and redefines the two states that are left), WIDE (extends TALL) and a page
// whose sample holds `instances`.
function project(instances, tallExtra = { dropStates: ['hover'] }) {
  const root = tmp('ui-web-embed-drop');
  const all = [
    ['panel', 'DS-PANEL', Object.keys(PANEL), {}],
    ['tall', 'DS-TALL', ['default', 'loading'], { extends: 'DS-PANEL@1', ...tallExtra }],
    ['wide', 'DS-WIDE', ['default', 'loading'], { extends: 'DS-TALL@1' }],
    ['page', 'DS-PAGE', ['default'], {}],
  ];
  for (const [dir, id, names, extra] of all) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), names, extra));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
  }
  for (const [name, text] of Object.entries(PANEL)) put(root, SAMPLE('panel', name), text);
  for (const [dir, id] of [['tall', 'DS-TALL'], ['wide', 'DS-WIDE']]) {
    put(root, SAMPLE(dir), sample(id, dir, '<h2 data-ds-text="title">One</h2>'));
    put(root, SAMPLE(dir, 'loading'), sample(id, `${dir} ${dir}--loading`, '<h2 data-ds-text="title">One</h2>'));
  }
  put(root, PAGE, `<main data-ds="DS-PAGE@1" class="page">\n${instances.map((i) => `  ${i}`).join('\n')}\n</main>\n`);
  put(root, '.claude/ui-web.json', {});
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
// The EMBED-UNKNOWN-STATE lines of a run: the panel of the fixture is indistinct on purpose, so its pair is in every run.
const unk = (r) => `${r.code} ${r.lines.filter((l) => l.startsWith('EMBED-UNKNOWN-STATE')).join('|')}`;
const UNKNOWN = (line, id, state) => `EMBED-UNKNOWN-STATE ${PAGE}:${line} ${id} ${state}`;
const IND = (id, dir, s1, s2) => `EMBED-STATE-INDISTINCT ${SAMPLE(dir, s2)}:1 ${id} ${s1} ${s2}`;

(async () => {
  // ---- UI-WEB-441: an instance naming a dropped state is EMBED-UNKNOWN-STATE ---------------------------------------------------------------------
  {
    const inst = (id, state) => `<div data-ds="${id}@1" data-ds-state="${state}">x</div>`;
    const control = project([inst('DS-PANEL', 'hover')]);
    const r0 = await exec(control, 'check');
    check('UI-WEB-441 control: the base element declares the state, so an instance of it is no EMBED-UNKNOWN-STATE', !r0.lines.some((l) => l.startsWith('EMBED-UNKNOWN-STATE')), sum(r0));
    const root = project([inst('DS-TALL', 'hover')]);
    eq('UI-WEB-441 UI-PAL-24 an instance naming a state its element drops is EMBED-UNKNOWN-STATE naming the element and the state', `1 ${UNKNOWN(2, 'DS-TALL', 'hover')}`, unk(await exec(root, 'check')));
    const before = read(root, PAGE);
    eq('UI-WEB-441 UI-WEB-153 refresh prints the same finding', `1 ${UNKNOWN(2, 'DS-TALL', 'hover')}`, unk(await exec(root, 'refresh')));
    eq('UI-WEB-441 UI-WEB-153 and leaves the instance untouched', before, read(root, PAGE));
    const kid = project([inst('DS-WIDE', 'hover')]);
    eq('UI-WEB-441 UI-PAL-27 an instance of an element that extends the dropping one names a dropped state too', `1 ${UNKNOWN(2, 'DS-WIDE', 'hover')}`, unk(await exec(kid, 'check')));
    const combo = project([inst('DS-TALL', 'loading hover')]);
    const rc = await exec(combo, 'check');
    check('UI-WEB-441 a combination that names the dropped state is refused with the same finding', rc.lines.some((l) => l.startsWith(`EMBED-UNKNOWN-STATE ${PAGE}:2 DS-TALL `) && l.includes('hover')), sum(rc));
    const fine = project([inst('DS-TALL', 'loading')]);
    check('UI-WEB-441 an instance naming a state that is left is no EMBED-UNKNOWN-STATE', !(await exec(fine, 'check')).lines.some((l) => l.startsWith('EMBED-UNKNOWN-STATE')));
    // without the key the same instance names a declared state
    const nodrop = project([inst('DS-TALL', 'hover')], {});
    check('UI-WEB-441 UI-PAL-22 without dropStates the state is inherited and the instance is no EMBED-UNKNOWN-STATE', !(await exec(nodrop, 'check')).lines.some((l) => l.startsWith('EMBED-UNKNOWN-STATE')));
  }
  // ---- UI-WEB-441, UI-PAL-27: the name declared again by a further element is an ordinary own state ------------------------------------------------
  {
    const root = project([`<div data-ds="DS-WIDE@1" data-ds-state="hover">x</div>`]);
    const wide = JSON.parse(read(root, `${DIR('wide')}/design/wide.json`));
    wide.states.push({ name: 'hover', sample: SAMPLE('wide', 'hover') });
    put(root, `${DIR('wide')}/design/wide.json`, wide);
    put(root, SAMPLE('wide', 'hover'), sample('DS-WIDE', 'wide wide--hover', '<h2 data-ds-text="title">One</h2>'));
    const r = await exec(root, 'check');
    check('UI-WEB-441 UI-PAL-27 a state declared again is a state of the element: no EMBED-UNKNOWN-STATE for it', !r.lines.some((l) => l.startsWith('EMBED-UNKNOWN-STATE')), sum(r));
  }
  // ---- UI-WEB-390, UI-PAL-24: the pairs are those of the resolved states -----------------------------------------------------------------------
  {
    const root = project([]);
    const r = await exec(root, 'check');
    eq('UI-WEB-390 UI-WEB-441 the base element has the pair of its indistinct states, none names the element that drops one of them', `1 ${IND('DS-PANEL', 'panel', 'default', 'hover')}`, sum(r));
    const nodrop = project([], {});
    const rn = await exec(nodrop, 'check');
    check('UI-WEB-390 control: the derived element that drops nothing is judged on its own states too, none is a pair with the inherited hover', !rn.lines.some((l) => l.includes('DS-TALL')), sum(rn));
  }

  finish('ui-web-embed with dropStates (an instance naming a state its element drops is EMBED-UNKNOWN-STATE and left untouched, down the chain, alone or in a combination; a state declared again is a state; the pairs of EMBED-STATE-INDISTINCT are the resolved states)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
