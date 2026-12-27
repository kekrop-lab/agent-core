// tests/lib/ui-web-embed-convert-closed-combination-cases.cjs -- the cases of tests/ui-web-embed.test.sh for `convert` over an instance of a combination of
// states that `refresh` wrote, where a text mark of a nested instance inside a closed fill carries the instance's own value (facts UI-WEB-194, UI-WEB-430,
// UI-WEB-434, UI-WEB-461): the marks inside a closed fill are places of the element when a copy is compared with a combination of states exactly as they are
// when it is compared with one state, so a difference at such a mark is the instance's value and never a change a state must show. The fixture is a project of
// neutral elements (a button that owns a label text on an attribute, a frame whose slot is closed, a panel whose sample fills that slot with two buttons, a
// page); no Storybook, no browser. The command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page');

// The button: a label text on the attribute `aria-label`, and a state `wide` that adds a class.
const BTN = { default: '<button data-ds="DS-BTN@1" class="btn" type="button" aria-label="Base" data-ds-text="label-1@aria-label">Go</button>\n', wide: '<button data-ds="DS-BTN@1" class="btn btn-wide" type="button" aria-label="Base" data-ds-text="label-1@aria-label">Go</button>\n' };
const btn = (state, label, role = 'one') => `<span class="cell cell-${role}">${btnOnly(state, label)}</span>`;
const btnOnly = (state, label) => `<button data-ds="DS-BTN@1" class="btn${state === 'wide' ? ' btn-wide' : ''}" type="button" aria-label="${label}" data-ds-state="${state}" data-ds-text="label-1@aria-label">Go</button>`;
const bareBtn = (state, label, role = 'one') => `<span class="cell cell-${role}">${bareOnly(state, label)}</span>`;
const bareOnly = (state, label) => `<button data-ds="DS-BTN@1" class="btn${state === 'wide' ? ' btn-wide' : ''}" type="button" aria-label="${label}">Go</button>`;
const FRAME = '<div data-ds="DS-FRAME@1" class="frame"><div class="frame__body" data-ds-slot="body">Empty</div></div>\n';
const frame = (inner, attr = ' data-ds-closed-slot="body"') => `<div data-ds="DS-FRAME@1" class="frame" data-ds-state="default"><div class="frame__body" data-ds-slot="body"${attr}>${inner}</div></div>`;
const bareFrame = (inner) => `<div data-ds="DS-FRAME@1" class="frame"><div class="frame__body">${inner}</div></div>`;
// The panel: two buttons in the closed fill of the frame. The state `a` widens the first button and changes its label text; the state `b` widens the second.
const panelOf = (cls, first, second, state = '') => `<section data-ds="DS-PANEL@1" class="${cls}"${state}>${frame(first + second)}</section>`;
const PANEL = {
  default: `${panelOf('panel', btn('default', 'Base'), btn('default', 'Base', 'two'))}\n`,
  a: `${panelOf('panel', btn('wide', 'Other'), btn('default', 'Base', 'two'))}\n`,
  b: `${panelOf('panel', btn('default', 'Base'), btn('wide', 'Base', 'two'))}\n`,
};
const MINE = 'Mine';
const inst = (state) => `<section data-ds="DS-PANEL@1" class="panel" data-ds-state="${state}">${frame(btn('default', MINE) + btn('default', MINE, 'two'))}</section>`;
const copyOf = (first, second) => `<section data-ds="DS-PANEL@1" class="panel">${bareFrame(bareBtn(first, MINE) + bareBtn(second, MINE, 'two'))}</section>`;
const page = (inner) => `<main data-ds="DS-PAGE@1" class="page">\n  ${inner}\n</main>\n`;

function passport(id, name, states) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((s) => ({ name: s, sample: SAMPLE(name, s) })), events: [], textSlots: [], styles: [`${DIR(name)}/design/${name}.css`] };
}
function project(pageText) {
  const root = tmp('ui-web-embed-convert-closed-combination');
  const all = { btn: ['DS-BTN', BTN], frame: ['DS-FRAME', { default: FRAME }], panel: ['DS-PANEL', PANEL], page: ['DS-PAGE', { default: page('') }] };
  for (const [name, [id, samples]] of Object.entries(all)) {
    put(root, `${DIR(name)}/design/${name}.json`, passport(id, name, Object.keys(samples)));
    put(root, `${DIR(name)}/design/${name}.css`, `.${name} { }\n`);
    for (const [state, text] of Object.entries(samples)) put(root, SAMPLE(name, state), text);
  }
  put(root, '.claude/ui-web.json', {});
  put(root, PAGE, pageText);
  return root;
}
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function exec(root, command, ...extra) {
  const r = await embed.run(embed.parseArgs([command, '--root', root, ...extra]));
  return { code: r.code, lines: r.lines };
}
// The `CONVERT-` lines of the panel in a run (the nested copies of the frame and the buttons convert first and are no subject here), with the file path left out, so a case does not depend on the scratch directory.
const found = (r) => r.lines.filter((l) => l.startsWith('CONVERT-') && / DS-PANEL /.test(l)).map((l) => l.replace(/^(\S+) \S+:(\d+)/, '$1 <file>:$2')).join('|');

(async () => {
  // Round trip: `refresh` writes the instance of the states with the value `Mine` at the label marks of the closed fill, the same markup without
  // `data-ds-state` is the copy that `convert` reads back and writes as that very instance. The state `a` changes the label text its sample holds
  // at a mark and a class of the first button, the state `b` a class of the second button; the combination has no conflict.
  for (const [states, token, first, second] of [['a b', 'a,b', 'wide', 'wide'], ['a', 'a', 'wide', 'default'], ['b', 'b', 'default', 'wide']]) {
    const kind = states === 'a b' ? 'the combination' : `the single state ${states} (control)`;
    const root = project(page(inst(states)));
    const refreshed = await exec(root, 'refresh');
    // The buttons the skeleton holds as `default` and the refresh changes are named (UI-WEB-669).
    const nested = `EMBED-NESTED-STATE ${PAGE}:2 DS-PANEL DS-BTN "default" "wide"${states === 'a b' ? ' (first of 2)' : ''}`;
    eq(`UI-WEB-194 UI-WEB-669 refresh writes ${kind} with no finding`, `0 ${nested}|ui-web-embed: OK (1 refreshed, 11 unchanged)`, `${refreshed.code} ${refreshed.lines.join('|')}`);
    const written = read(root, PAGE);
    eq(`UI-WEB-430 UI-WEB-434 refresh writes the value of the instance at the marks of the closed fill (${kind})`, page(`<section data-ds="DS-PANEL@1" class="panel" data-ds-state="${states}">${frame(btn(first, MINE) + btn(second, MINE, 'two'))}</section>`), written);
    put(root, PAGE, page(copyOf(first, second)));
    const dry = await exec(root, 'convert', '--dry-run');
    eq(`UI-WEB-194 UI-WEB-434 UI-WEB-461 convert matches the copy of ${kind}: a difference at a mark inside the closed fill is the value of the instance, no dropped state`, `0 CONVERT-COPY <file>:2 DS-PANEL ${token}`, `${dry.code} ${found(dry)}`);
    const done = await exec(root, 'convert');
    eq(`UI-WEB-194 convert converts the copy of ${kind}`, 0, done.code);
    eq(`UI-WEB-194 UI-WEB-434 convert writes ${kind} back byte for byte as refresh wrote it`, written, read(root, PAGE));
  }
  finish('ui-web-embed convert closed combination (a copy of a combination of states with its own value at a text mark inside a closed fill converts back)');
})();
