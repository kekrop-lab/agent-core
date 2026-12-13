// tests/lib/ui-web-embed-closed-slot-fill-cases.cjs -- the cases of tests/ui-web-embed.test.sh for `data-ds-closed-slot` at the node where the
// expansion of an instance V writes it from V's own sample while V stands in the slot fill of a nested layout instance C, with and without an
// unmarked copy of another element around C (fact UI-WEB-427, with UI-WEB-399 and UI-WEB-401). C is an instance whose own element is a slot (a
// root that is a slot record), so what stands in it is a fill of C, and the climb from the node that V writes stops at that fill: `check` must
// accept what `refresh` wrote there, whatever encloses C. A hand-written attribute that no sample writes at that node stays
// `EMBED-CLOSED-SLOT ... outside a passed-through place`. The fixture is a project of neutral elements (a block that closes the slot of its tray,
// a tray whose root is a slot, a box, a shell that is a slot, a frame), a screen and a layout; no Storybook, no browser. The command runs in
// process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const PAGE_ROW = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';
const SAMPLE = (name) => `${DIR(name)}/design/samples/default.html`;
const PAGE = SAMPLE('page');
const SCREEN_DIR = 'src/features/main/screens/home';
const SCREEN = `${SCREEN_DIR}/design/samples/default.html`;
const LAYOUT_DIR = 'src/app/layouts/main';
const LAYOUT = `${LAYOUT_DIR}/design/samples/default.html`;

const CLOSED = ' data-ds-closed-slot="content"';
const BOX = '<div data-ds="DS-BOX@1" class="box"><span class="box__label" data-ds-text="label">Box</span><div class="box__body" data-ds-slot="content">Empty</div></div>\n';
const box = (label, body) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label" data-ds-text="label">${label}</span><div class="box__body" data-ds-slot="content">${body}</div></div>`;
const TRAY = '<div data-ds="DS-TRAY@1" class="tray" data-ds-slot="content">Empty</div>\n';
const tray = (body, attr = '') => `<div data-ds="DS-TRAY@1" class="tray" data-ds-state="default" data-ds-slot="content"${attr}>${body}</div>`;
const BLOCK = `<section data-ds="DS-BLOCK@1" class="block">${tray(box('Box', 'A'), CLOSED)}</section>\n`;
// The shell is the nested layout instance C: its own element is a slot. The frame is the unmarked copy that holds it.
const SHELL = '<div data-ds="DS-SHELL@1" class="shell" data-ds-slot="main">Empty</div>\n';
const shell = (body) => `<div data-ds="DS-SHELL@1" class="shell" data-ds-state="default" data-ds-slot="main">${body}</div>`;
const FRAME = '<div data-ds="DS-FRAME@1" class="frame"><div data-ds="DS-SHELL@1" class="shell" data-ds-slot="main">Empty</div></div>\n';
const frameCopy = (inner) => `<div data-ds="DS-FRAME@1" class="frame">${inner}</div>`;
const BARE = '<section data-ds="DS-BLOCK@1" data-ds-state="default"></section>';

function passport(id, dir) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }], events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}

function project(files = {}) {
  const root = tmp('ui-web-embed-closed-slot-fill');
  const samples = { block: BLOCK, box: BOX, tray: TRAY, shell: SHELL, frame: FRAME, page: PAGE_ROW };
  for (const [dir, text] of Object.entries(samples)) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(`DS-${dir.toUpperCase()}`, DIR(dir)));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    put(root, SAMPLE(dir), text);
  }
  put(root, `${SCREEN_DIR}/design/home.json`, { level: 'screen', route: '/', layout: 'main', builtFrom: ['DS-FRAME'], states: [{ name: 'default', sample: SCREEN }] });
  put(root, SCREEN, '<div class="screen__row"><i>x</i></div>\n');
  put(root, `${LAYOUT_DIR}/design/main.json`, { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: LAYOUT }] });
  put(root, LAYOUT, '<div class="layout__side"><i>x</i></div>\n');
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
const closedLines = (r) => r.lines.filter((l) => l.startsWith('EMBED-CLOSED-SLOT'));
const OUTSIDE = 'outside a passed-through place';
// The sample of the element X (the page) as a stage holds it: the own element of X stands beside the instances, so the node that the expansion
// writes lies outside the own element of X and is judged by the instance that writes it.
const inStage = (inner) => `<div class="stage">\n${inner}\n<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n</div>\n`;

(async () => {
  const where = [
    ['the fill of a layout instance', inStage(shell(`\n${BARE}\n`))],
    ['the fill of a layout instance inside an unmarked copy', inStage(frameCopy(shell(`\n${BARE}\n`)))],
  ];
  for (const [label, text] of where) {
    const root = project({ [PAGE]: text });
    await exec(root, 'refresh');
    const after = read(root, PAGE);
    check(`UI-WEB-427 UI-WEB-399 refresh writes the attribute at the tray inside the expansion of the block in ${label}`, after.includes(`data-ds-slot="content"${CLOSED}>`), after);
    const c = await exec(root, 'check');
    eq(`UI-WEB-427 UI-WEB-401 check accepts what refresh wrote in ${label}, with no EMBED-CLOSED-SLOT`, '0|', `${c.code}|${closedLines(c).join('|')}`);
    await exec(root, 'refresh');
    eq(`UI-WEB-427 a second refresh in ${label} changes nothing`, after, read(root, PAGE));
  }

  // The refusals that stay: the sample of the tray writes no attribute, so a hand-written one on a tray in that fill is refused.
  const refused = [
    ['a tray in the fill of a layout instance', inStage(shell(`\n${tray('x', CLOSED)}\n`))],
    ['a tray in the fill of a layout instance inside an unmarked copy', inStage(frameCopy(shell(`\n${tray('x', CLOSED)}\n`)))],
    ['a tray in an unmarked copy that stands in no fill', inStage(frameCopy(tray('x', CLOSED)))],
  ];
  for (const [label, text] of refused) {
    const root = project({ [PAGE]: text });
    const r = await exec(root, 'check');
    check(`UI-WEB-427 UI-WEB-401 the attribute written by hand on ${label}, whose sample writes none there, is still refused`, closedLines(r).length === 1 && closedLines(r)[0].endsWith(OUTSIDE), JSON.stringify(r.lines));
    await exec(root, 'refresh');
    eq(`UI-WEB-427 UI-WEB-402 and refresh leaves ${label} as it is`, text, read(root, PAGE));
  }

  finish('ui-web embed closed slot fill (the attribute that the expansion of an instance writes from its own sample, accepted in the fill of a layout instance with and without an unmarked copy around it; the hand-written attribute still refused)');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
