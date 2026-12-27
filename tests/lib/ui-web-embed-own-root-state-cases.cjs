// tests/lib/ui-web-embed-own-root-state-cases.cjs -- the cases of tests/ui-web-embed-own-root-state.test.sh (Task #1466; facts UI-WEB-180, UI-WEB-182):
// reading a sample never overflows the call stack. A state written on the own root of a sample makes no instance, so a sample that holds no instance of its
// element is judged clean; samples that embed each other through a closed slot are EMBED-CYCLE. The fixture is a project of neutral elements (a tab, a box,
// two panes); no Storybook, no browser. The command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state) => `${DIR(name)}/design/samples/${state}.html`;

const BOX = '<div data-ds="DS-BOX@1" data-ds-slot="content">x</div>';
const box = (attr = '') => `<div data-ds="DS-BOX@1" data-ds-state="default" data-ds-slot="content"${attr}>x</div>`;
const tab = (mark, tail = '') => `<section data-ds="DS-TAB@1"${mark === '' ? '' : ` data-ds-state="${mark}"`}>${box()}${tail}</section>`;

// `elements` is {name: {state: markup}}.
function project(elements) {
  const root = tmp('ui-web-embed-own-root-state');
  for (const [name, states] of Object.entries(elements)) {
    put(root, `${DIR(name)}/design/${name}.json`, {
      level: 'base', id: `DS-${name.toUpperCase()}`, version: 1, sizes: [], variants: [],
      states: Object.keys(states).map((s) => ({ name: s, sample: SAMPLE(name, s) })), events: [], textSlots: [], styles: [`${DIR(name)}/design/${name}.css`],
    });
    put(root, `${DIR(name)}/design/${name}.css`, `.${name} { }\n`);
    for (const [state, text] of Object.entries(states)) put(root, SAMPLE(name, state), `${text}\n`);
  }
  put(root, '.claude/ui-web.json', {});
  return root;
}
const samplesOf = (root, elements) => Object.entries(elements).flatMap(([name, states]) => Object.keys(states).map((s) => fs.readFileSync(path.join(root, ...SAMPLE(name, s).split('/')), 'utf8'))).join('');
// The run, with an exception reported as its own outcome so a failed case names it.
async function exec(root, command) {
  try {
    const r = await embed.run(embed.parseArgs([command, '--root', root]));
    return { code: r.code, lines: r.lines };
  } catch (e) {
    return { code: `exception: ${e.message}`, lines: [] };
  }
}
const findings = (r) => r.lines.filter((l) => l.startsWith('EMBED-')).join('|');

(async () => {
  const marked = [
    ['the sample of the only state marks its root with that state', { default: tab('default') }],
    ['the sample of a second state marks its root with the first', { default: tab(''), other: tab('default', '<i>y</i>') }],
    ['the sample of a second state marks its root with its own state', { default: tab(''), other: tab('other', '<i>y</i>') }],
    ['the sample of a second state marks its root with both states', { default: tab(''), other: tab('default other', '<i>y</i>') }],
    ['two samples mark their roots with the state of each other', { default: tab('other'), other: tab('default', '<i>y</i>') }],
  ];
  for (const [label, states] of marked) {
    const elements = { box: { default: BOX }, tab: states };
    for (const command of ['check', 'refresh', 'convert']) {
      const root = project(elements);
      const before = samplesOf(root, elements);
      const r = await exec(root, command);
      eq(`UI-WEB-180 ${command}: no finding and no exception where ${label}`, '0|', `${r.code}|${findings(r)}`);
      eq(`UI-WEB-180 ${command} rewrites no sample where ${label}`, before, samplesOf(root, elements));
    }
  }

  // A marked root is read as an unmarked one where a node fills a slot of the element: the same finding, the same rewrite. Once a slot at the top of the
  // sample, once a slot inside the closed fill of a nested instance.
  const at = (inner) => `<b data-ds="DS-VALUE@1" data-ds-state="default"${inner}>A</b>`;
  const grid = (inner) => `<div data-ds="DS-GRID@1" data-ds-state="default" data-ds-slot="cell" data-ds-closed-slot="cell">${inner}</div>`;
  const pane = (mark, inner) => `<section data-ds="DS-PANE@1"${mark}>${inner}</section>`;
  const filled = [
    ['a template slot at the top', 'DS-BOX', { box: { default: BOX } },
      pane('', '<template data-ds-slot="t"></template>'),
      `<template data-ds-slot="t"></template>${box(' data-ds-fill="t"')}`],
    ['a node slot in an own fill', 'DS-VALUE', { value: { default: '<b data-ds="DS-VALUE@1" data-ds-text="value">A</b>' }, grid: { default: '<div data-ds="DS-GRID@1" data-ds-slot="cell"></div>' } },
      pane('', grid(at(' data-ds-slot="total"'))),
      `${grid(at(' data-ds-fill="total"'))}<i>y</i>`],
  ];
  const MARK = ' data-ds-state="default"';
  for (const [label, id, others, first, second] of filled) {
    const rewritten = [];
    for (const mark of ['', MARK]) {
      const elements = { ...others, pane: { default: first, other: pane(mark, second) } };
      const root = project(elements);
      const read = () => fs.readFileSync(path.join(root, ...SAMPLE('pane', 'other').split('/')), 'utf8');
      const word = mark === '' ? 'an unmarked' : 'a marked';
      const c = await exec(root, 'check');
      eq(`UI-WEB-180 check: the node is judged under ${word} root with ${label}`, `1|EMBED-DRIFT ${SAMPLE('pane', 'other')}:1 ${id} default`, `${c.code}|${findings(c)}`);
      const r = await exec(root, 'refresh');
      eq(`UI-WEB-180 refresh: no finding under ${word} root with ${label}`, '0|', `${r.code}|${findings(r)}`);
      rewritten.push(read().replace(`DS-PANE@1"${MARK}`, 'DS-PANE@1"'));
    }
    eq(`UI-WEB-180 refresh writes the same sample under a marked and an unmarked root with ${label}`, rewritten[0], rewritten[1]);
  }

  // A real cycle that the reading of a closed slot walks: the pane embeds itself, directly or through the other one.
  const holds = (id, inner) => `<section data-ds="DS-${id}@1">${inner}</section>`;
  const instance = (id) => `<section data-ds="DS-${id}@1" data-ds-state="default">${box(' data-ds-closed-slot="content"')}</section>`;
  const cycles = [
    ['a sample holds an instance of its own element', { pane: { default: holds('PANE', instance('PANE')) } }, [['pane', 'PANE']]],
    ['two samples hold each other', { pane: { default: holds('PANE', instance('SIDE')) }, side: { default: holds('SIDE', instance('PANE')) } }, [['pane', 'SIDE'], ['side', 'PANE']]],
  ];
  for (const [label, panes, at] of cycles) {
    const elements = { box: { default: BOX }, ...panes };
    const want = at.map(([name, id]) => `EMBED-CYCLE ${SAMPLE(name, 'default')}:1 DS-${id} default`).join('|');
    for (const command of ['check', 'refresh']) {
      const root = project(elements);
      const before = samplesOf(root, elements);
      const r = await exec(root, command);
      eq(`UI-WEB-182 UI-WEB-180 ${command}: EMBED-CYCLE where ${label}`, `1|${want}`, `${r.code}|${findings(r)}`);
      eq(`UI-WEB-182 ${command} leaves the files untouched where ${label}`, before, samplesOf(root, elements));
    }
    const root = project(elements);
    const before = samplesOf(root, elements);
    const r = await exec(root, 'convert');
    eq(`UI-WEB-182 convert ends without an exception where ${label}`, 0, r.code);
    eq(`UI-WEB-182 convert leaves the files untouched where ${label}`, before, samplesOf(root, elements));
  }

  // A ring of three samples, one of them refused: the refused one closes the cycle for its own instance and is no source for the two others, whatever
  // the names, and so whatever sample is read first.
  const refused = '<div data-ds="DS-BOX@1" data-ds-state="default" data-ds-slot="content"><p data-ds-slot="q" data-ds-closed-slot="q">x</p></div>';
  const held = (id, state) => `<section data-ds="DS-${id}@1" data-ds-state="${state}"></section>`;
  const why = 'closed slot refused: outside a passed-through place';
  for (const [a, b, c] of [['ONE', 'TWO', 'SIX'], ['SIX', 'TWO', 'ONE']]) {
    const [na, nb, nc] = [a, b, c].map((x) => x.toLowerCase());
    const root = project({
      box: { default: BOX },
      [na]: { default: holds(a, held(c, 'other')) },
      [nb]: { default: holds(b, held(a, 'default') + refused) },
      [nc]: { default: holds(c, 'z'), other: holds(c, held(b, 'default')) },
    });
    const want = [
      `EMBED-CLOSED-SLOT ${SAMPLE(nb, 'default')}:1 q outside a passed-through place`,
      `EMBED-CYCLE ${SAMPLE(nb, 'default')}:1 DS-${a} default`,
      `EMBED-SOURCE-UNPARSABLE ${SAMPLE(na, 'default')}:1 DS-${c} other ${SAMPLE(nc, 'other')} ${why}`,
      `EMBED-SOURCE-UNPARSABLE ${SAMPLE(nc, 'other')}:1 DS-${b} default ${SAMPLE(nb, 'default')} ${why}`,
    ].sort().join('|');
    const r = await exec(root, 'check');
    eq(`UI-WEB-180 UI-WEB-182 check: the same findings in a ring with a refused sample, the elements named ${a}, ${b}, ${c}`, `1|${want}`, `${r.code}|${findings(r).split('|').sort().join('|')}`);
  }

  finish('ui-web embed own root state (a state on the own root of a sample is judged clean; samples that embed each other through a closed slot are EMBED-CYCLE)');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
