// tests/lib/ui-web-embed-convert-unusable-reason-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the reason `no state matches` of
// `ui-web-embed.cjs convert` when some states of the element have an unusable sample (Task #1351, facts UI-WEB-205, UI-DSG-67): the reason names
// those states, in palette order and comma-joined, between `no state matches` and `;`; with no unusable state it is unchanged, and with no usable
// state the reason stays `sample unusable: <reason>`. The command runs in process on a fixture project of neutral elements; no Storybook, no browser.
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
const SUMMARY = (e, c, u, a, dry = true) => `ui-web-embed: convert ${dry ? '--dry-run ' : ''}${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const at = (n) => `${PAGE}:${n}`;

const chip = (cls, text) => `<div data-ds="DS-CHIP@1" class="${cls}"><span class="chip__t">${text}</span></div>\n`;
// A toggle of two states that each add a class, so the copy of both is a set of states.
const tog = (cls) => `<button data-ds="DS-TOG@1" class="${cls}" type="button"><i class="tog__i"></i></button>\n`;

// A sample holding an element no end tag closes: it reads, but `convert` cannot work on it, so the state is unusable (UI-WEB-266).
const broken = (id, cls) => `<div data-ds="${id}@1" class="${cls}"><ul><li>x</ul></div>\n`;
const NOEND = 'sample unparsable: an element of the sample has no end tag';

// Each element: [dir, id, states in the order of the passport, files].
const ELEMENTS = [
  // `default` is usable, `zeta` and `beta` are unusable (no file), `mid` is usable: the list holds the two in palette order.
  ['chip', 'DS-CHIP', ['default', 'zeta', 'mid', 'beta'], { default: chip('chip', 'Go'), zeta: broken('DS-CHIP', 'chip'), mid: chip('chip chip-mid', 'Go'), beta: broken('DS-CHIP', 'chip') }],
  // Every state is usable.
  ['plain', 'DS-PLAIN', ['default', 'mid'], { default: '<p data-ds="DS-PLAIN@1" class="plain">A</p>\n', mid: '<p data-ds="DS-PLAIN@1" class="plain plain-mid">A</p>\n' }],
  // No state is usable (the reason is that of the first).
  ['dead', 'DS-DEAD', ['default', 'other'], { default: broken('DS-DEAD', 'dead'), other: broken('DS-DEAD', 'dead') }],
  // One usable state, one whose sample embeds the element itself (a cycle: its own reason, UI-WEB-209) and one unusable: only the last is named.
  ['mix', 'DS-MIX', ['default', 'loop', 'bad'], { default: '<p data-ds="DS-MIX@1" class="mix">A</p>\n', loop: '<p data-ds="DS-MIX@1" class="mix mix-loop"><i data-ds="DS-MIX@1" class="mix"></i></p>\n', bad: broken('DS-MIX', 'mix') }],
  // Two usable states that combine, and one unusable state.
  ['tog', 'DS-TOG', ['default', 'on', 'big', 'gone'], { default: tog('tog'), on: tog('tog tog-on'), big: tog('tog tog-big'), gone: broken('DS-TOG', 'tog') }],
];

function passport(id, dir, names) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: names.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}
function project(files = {}, only = null) {
  const root = tmp('ui-web-embed-convert-unusable');
  for (const [dir, id, names, samples] of ELEMENTS) {
    if (only !== null && !only.includes(id)) continue;
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), names));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    for (const [name, text] of Object.entries(samples)) put(root, SAMPLE(dir, name), text);
  }
  put(root, `${DIR('page')}/design/page.json`, passport('DS-PAGE', DIR('page'), ['default']));
  put(root, `${DIR('page')}/design/page.css`, '.page { }\n');
  put(root, PAGE, '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n');
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(files)) put(root, rel, content);
  return root;
}
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
const exec = async (root, command, args = []) => {
  const r = await embed.refresh(embed.parseArgs([command, '--root', root, ...args]));
  return { code: r.code, lines: r.lines };
};
const sum = (r) => `${r.code} ${r.lines.join('|')}`;

(async () => {
  // ---- UI-WEB-205: the unusable states are named, in palette order ------------------------------------------------------------------------------------
  {
    const copy = '<section data-ds="DS-CHIP@1" class="chip"><span class="chip__t">Go</span></section>';
    const root = project({ [PAGE]: page(copy) }, ['DS-CHIP']);
    const before = fs.readFileSync(path.join(root, ...PAGE.split('/')), 'utf8');
    const r = await exec(root, 'convert', ['--dry-run']);
    eq('UI-WEB-205 a copy no usable state matches, of an element with two unusable states, lists them in palette order before the nearest usable state', `1 CONVERT-UNMATCHED ${at(3)} DS-CHIP no state matches (unusable: zeta,beta); mid first differs at line 3: root class (expected "chip chip-mid", found "chip")|${SUMMARY(0, 0, 1, 0)}`, sum(r));
    eq('UI-WEB-205 the dry run writes nothing', before, fs.readFileSync(path.join(root, ...PAGE.split('/')), 'utf8'));
    const real = await exec(root, 'convert');
    eq('UI-WEB-205 the run that writes gives the same reason', sum(r).replace('--dry-run ', ''), sum(real));
  }

  // ---- UI-WEB-205: a copy that a usable state matches is converted whatever the unusable states --------------------------------------------------------
  {
    const root = project({ [PAGE]: page('<div data-ds="DS-CHIP@1" class="chip"><span class="chip__t">Go</span></div>') }, ['DS-CHIP']);
    eq('UI-WEB-205 UI-WEB-196 a copy that a usable state matches is converted, the unusable states are no finding', `0 CONVERT-COPY ${at(3)} DS-CHIP default|${SUMMARY(0, 1, 0, 0)}`, sum(await exec(root, 'convert', ['--dry-run'])));
  }

  // ---- UI-WEB-205: no unusable state, the reason is unchanged ---------------------------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page('<section data-ds="DS-PLAIN@1" class="plain">A</section>') }, ['DS-PLAIN']);
    eq('UI-WEB-205 an element with no unusable state keeps `no state matches; <state> first differs …` with no list', `1 CONVERT-UNMATCHED ${at(3)} DS-PLAIN no state matches; mid first differs at line 3: root class (expected "plain plain-mid", found "plain")|${SUMMARY(0, 0, 1, 0)}`, sum(await exec(root, 'convert', ['--dry-run'])));
  }

  // ---- UI-WEB-205 UI-WEB-366: no usable state, the reason is `sample unusable` and names no list ---------------------------------------------------------
  {
    const root = project({ [PAGE]: page('<p data-ds="DS-DEAD@1" class="dead" title="x">A</p>') }, ['DS-DEAD']);
    eq('UI-WEB-205 UI-WEB-366 an element with no usable state keeps `sample unusable: <reason>`', `1 CONVERT-UNMATCHED ${at(3)} DS-DEAD sample unusable: ${NOEND}|${SUMMARY(0, 0, 1, 0)}`, sum(await exec(root, 'convert', ['--dry-run'])));
  }

  // ---- UI-WEB-205 UI-WEB-366: a state of another kind (a cycle) is not named, only the unusable one ------------------------------------------------
  {
    const root = project({ [PAGE]: page('<section data-ds="DS-MIX@1" class="mix">A</section>') }, ['DS-MIX']);
    const r = await exec(root, 'convert', ['--dry-run']);
    check('UI-WEB-205 UI-WEB-366 UI-WEB-209 the list names the state whose sample is unusable and not the one that is a cycle', r.lines.includes(`CONVERT-UNMATCHED ${at(3)} DS-MIX no state matches (unusable: bad); default first differs at line 3: element section`) && !r.lines.some((l) => /unusable: [^)]*loop/.test(l)), sum(r));
  }

  // ---- UI-WEB-239 UI-WEB-205: a set of states as the nearest state, with an unusable state -------------------------------------------------------------
  {
    // The copy has both classes of the set `on,big` and a text the sample does not hold: the nearest state is the set.
    const copy = '<button data-ds="DS-TOG@1" class="tog tog-on tog-big" type="button" title="x"><i class="tog__i"></i></button>';
    const root = project({ [PAGE]: page(copy) }, ['DS-TOG']);
    const r = await exec(root, 'convert', ['--dry-run']);
    eq('UI-WEB-239 UI-WEB-205 the nearest state is a set of two states, its name the names joined by a comma, and the unusable state is listed', `1 CONVERT-UNMATCHED ${at(3)} DS-TOG no state matches (unusable: gone); on,big first differs at line 3: attribute title|${SUMMARY(0, 0, 1, 0)}`, sum(r));
  }

  // ---- UI-DSG-67: the text the layer gives the Designer ---------------------------------------------------------------------------------------------
  {
    const style = readText(path.join(fx.repo, 'stack', 'ui-web', 'style.md'));
    const section = style.slice(style.indexOf('<!-- id: embedded -->'), style.indexOf('<!-- id: baselines -->'));
    check('UI-DSG-67 UI-WEB-205 the text gives the reason `no state matches (unusable: <S1>,<S2>,...)`, says the list holds the states whose sample is unusable, in palette order, and that the named samples are made usable', /no state matches \(unusable: <S1>,<S2>,\.\.\.\); <state> first differs/.test(section) && /in palette order, the states of the element whose sample is unusable/.test(section) && /make the named samples usable/.test(section));
  }

  finish('ui-web-embed convert unusable states in the no-match reason (the states with an unusable sample are listed in palette order, no list without one, `sample unusable` unchanged, a set as the nearest state, the Designer text)');
})();
