// tests/lib/ui-web-embed-combination-nested-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the instance of a combination of states of an
// element X whose sample holds, in the closed fill of a nested instance, a nested instance of another element that a state of X turns off by adding a
// boolean attribute and a class at its root (facts UI-WEB-224, UI-WEB-432). Another state of X changes a node beside it. What `refresh` writes for each
// of the two states alone and for their combination passes `check`: the nested root of the combination is written as the nested element expands it,
// with no finding `EMBED-DRIFT` on it. The fixture is a project of neutral elements (a button that owns its `type` and `disabled`, a tray that is a slot,
// a row that holds the buttons in the closed fill of a tray) and a page; no Storybook, no browser. The command runs in process. Node core only.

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

// The button owns its `type` and `disabled`; its state `off` adds the class `btn-off` and writes `disabled` before the owned `type`, and its state `small`
// adds a class. A button of a sample is as the expansion of the instance writes it.
const BTN = '<button data-ds="DS-BTN@1" class="btn" type="button" data-ds-attr="type disabled">Go</button>\n';
const BTN_OFF = '<button data-ds="DS-BTN@1" class="btn btn-off" disabled="" type="button" data-ds-attr="type">Go</button>\n';
const BTN_SMALL = '<button data-ds="DS-BTN@1" class="btn btn-small" type="button" data-ds-attr="type disabled">Go</button>\n';
const TRAY = '<div data-ds="DS-TRAY@1" class="tray" data-ds-slot="content">Empty</div>\n';
const ON = '<button data-ds="DS-BTN@1" class="btn btn-small" type="button" data-ds-state="small" data-ds-attr="type">Go</button>';
const OFF = '<button data-ds="DS-BTN@1" class="btn btn-off btn-small" type="button" disabled="" data-ds-state="off small" data-ds-attr="type">Go</button>';
// The disabled button of an instance of X, which holds no value for the owned `type`: the expansion writes `disabled` after the class.
const OFF_BARE = '<button data-ds="DS-BTN@1" class="btn btn-off btn-small" disabled="" data-ds-state="off small">Go</button>';
const tray = (...inner) => `<div data-ds="DS-TRAY@1" class="tray" data-ds-state="default" data-ds-slot="content" data-ds-closed-slot="content">${inner.join('')}</div>`;
// X: a tray whose closed fill holds a group of buttons, each in a wrapper, and a footer. `wide` adds a node in the footer; `last` swaps the disabled button.
const row = (state, buttons, note) => `<div data-ds="DS-ROW@1" class="row"${state}>${tray(`<p class="grp">${buttons.map((b) => `<span class="wrap">${b}</span>`).join('')}</p>`, `<p class="foot">${note}</p>`)}</div>`;
const ROW_STATES = { default: `${row('', [OFF, ON], '')}\n`, wide: `${row('', [OFF, ON], '<i>x</i>')}\n`, last: `${row('', [ON, OFF], '')}\n` };
const page = (inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner}\n</main>\n`;
const inst = (state, buttons) => row(` data-ds-state="${state}"`, buttons, state.includes('wide') ? '<i>x</i>' : '');

const ELEMENTS = [['btn', 'DS-BTN', ['default', 'off', 'small']], ['tray', 'DS-TRAY', ['default']], ['row', 'DS-ROW', ['default', 'wide', 'last']], ['page', 'DS-PAGE', ['default']]];
function passport(id, dir, states) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}
function project(files = {}) {
  const root = tmp('ui-web-embed-combination-nested');
  for (const [name, id, states] of ELEMENTS) {
    put(root, `${DIR(name)}/design/${name}.json`, passport(id, DIR(name), states));
    put(root, `${DIR(name)}/design/${name}.css`, `.${name} { }\n`);
  }
  put(root, SAMPLE('btn'), BTN);
  put(root, SAMPLE('btn', 'off'), BTN_OFF);
  put(root, SAMPLE('btn', 'small'), BTN_SMALL);
  put(root, SAMPLE('tray'), TRAY);
  for (const [state, text] of Object.entries(ROW_STATES)) put(root, SAMPLE('row', state), text);
  put(root, PAGE, page(''));
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(files)) put(root, rel, content);
  return root;
}
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function exec(root, command) {
  try {
    const r = await embed.run(embed.parseArgs([command, '--root', root]));
    return { code: r.code, lines: r.lines };
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, lines: [e.message] };
    throw e;
  }
}
const findings = (r) => r.lines.filter((l) => l.startsWith('EMBED-')).join('|');

(async () => {
  // The controls: the project with no instance of X on the page is clean, so a finding below is the instance's.
  const base = project();
  const clean = await exec(base, 'check');
  eq('UI-WEB-224 the fixture project is clean before an instance of X is written', '0|', `${clean.code}|${findings(clean)}`);

  const cases = [
    ['wide', [OFF_BARE, ON]],
    ['last', [ON, OFF_BARE]],
    ['last wide', [ON, OFF_BARE]],
  ];
  for (const [state, buttons] of cases) {
    const root = project({ [PAGE]: page(inst(state, buttons)) });
    const r = await exec(root, 'refresh');
    eq(`UI-WEB-224 UI-WEB-432 refresh of an instance of '${state}' ends with code 0`, 0, r.code);
    const after = read(root, PAGE);
    const c = await exec(root, 'check');
    eq(`UI-WEB-224 UI-WEB-432 check finds no EMBED-DRIFT after refresh of an instance of '${state}'`, '0|', `${c.code}|${findings(c)}`);
    if (state.includes('last')) {
      // The nested root is the one the expansion of its element writes: `disabled` after the class, no `type` and no record of it, the instance holding none.
      check(`UI-WEB-224 UI-WEB-432 the disabled button of an instance of '${state}' is written as the expansion of its element writes it`, after.includes(OFF_BARE), after);
    }
    await exec(root, 'refresh');
    eq(`UI-WEB-224 UI-WEB-432 a second refresh of an instance of '${state}' changes nothing`, after, read(root, PAGE));
  }

  finish('ui-web embed combination nested (the instance of a combination of states of X, whose closed fill holds a nested instance that a state turns off, written so that check finds no drift on the nested root; each of the states alone as the control)');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
