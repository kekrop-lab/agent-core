// tests/lib/ui-web-shot-outset-cases.cjs — the cases of tests/ui-web-shot-outset.test.sh (Task #1275; facts UI-WEB-296, UI-WEB-298 and the facts they
// extend: UI-PAL-6, UI-WEB-27, UI-WEB-30, UI-WEB-267): the manual outset `shotOutset` of a state of the passport, `{top,right,bottom,left}` in CSS px.
// `compare` hands it to the renderer for the sample and for the story of the state (the per-side maximum over the states of a combination), reads it
// from the resolved states, and refuses a bad value with exit 2. No browser: `compare` runs against tests/lib/outset-renderer.cjs, which records what the
// engine hands over. The elements and states are neutral (a toggle with `default`, `secondary`, `pressed` and `loud`). Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const { TOG, STORY_FILE, world } = require('./combination-world.cjs');

const SCRIPT = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const RENDERER = path.join(__dirname, 'outset-renderer.cjs');
const ZERO = { top: 0, right: 0, bottom: 0, left: 0 };
const side = (o) => JSON.stringify(Object.assign({}, ZERO, o));

// The passport of the toggle with a `shotOutset` on the states named by `outsets` ({state: value}); a value is written as given.
function declare(root, outsets) {
  const file = path.join(root, ...TOG.split('/'), 'design', 'tog.json');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const s of doc.states) if (Object.prototype.hasOwnProperty.call(outsets, s.name)) s.shotOutset = outsets[s.name];
  fs.writeFileSync(file, JSON.stringify(doc, null, 2));
}

// The built "Storybook" for the fake renderer: stories of the toggle, each {state}; the story file belongs to the component of the toggle.
function storybook(root, stories) {
  const entries = {};
  for (const [id, s] of Object.entries(stories)) {
    entries[id] = { type: 'story', id, name: id, title: id, importPath: `./${STORY_FILE}` };
    put(root, `storybook-static/${id}.story.json`, { ds: 'DS-TOG', screen: null, state: s.state, color: '0,0,0' });
  }
  put(root, 'storybook-static/index.json', { v: 5, entries });
}

function compare(root, ids) {
  put(root, 'elements.txt', `${ids.join('\n')}\n`);
  fs.rmSync(path.join(root, 'result'), { recursive: true, force: true });
  fs.rmSync(path.join(root, 'outset.log'), { force: true });
  return run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'result'), '--renderer', RENDERER],
    { env: Object.assign({}, process.env, { OUTSET_LOG: path.join(root, 'outset.log') }) });
}
// The calls the renderer recorded, one per line, sorted: the states run up to four at a time, so their order is not fixed.
function calls(root) {
  const file = path.join(root, 'outset.log');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).sort() : [];
}

// ---- UI-WEB-296: the sample and the story of a state get its shotOutset, a combination the per-side maximum --------------------------------
{
  const root = world();
  declare(root, { secondary: { top: 1, bottom: 10, left: 2 }, pressed: { top: 5, right: 7, bottom: 4 }, loud: {} });
  storybook(root, { 'tog--secondary': { state: 'secondary' }, 'tog--sp': { state: 'pressed,secondary' } });
  const r = compare(root, ['DS-TOG']);
  eq('UI-WEB-296 a valid shotOutset is no usage error (the run has findings only for the missing baselines)', 1, r.status);
  const got = calls(root);
  const expected = [
    `sample default.html DS-TOG ${side({})}`,
    `sample loud.html DS-TOG ${side({})}`,
    `sample pressed.html DS-TOG ${side({ top: 5, right: 7, bottom: 4 })}`,
    `sample secondary.html DS-TOG ${side({ top: 1, bottom: 10, left: 2 })}`,
    // the combination: the maximum of each side over `secondary` and `pressed`
    `sample sample.html DS-TOG ${side({ top: 5, right: 7, bottom: 10, left: 2 })}`,
    `story tog--secondary ${side({ top: 1, bottom: 10, left: 2 })}`,
    `story tog--sp ${side({ top: 5, right: 7, bottom: 10, left: 2 })}`,
  ].sort();
  eq('UI-WEB-296 a state with no key or with {} is 0 on every side, a missing side is 0, the sample and the story of a state have its outset, and a combination has the maximum per side',
    expected.join('\n'), got.join('\n'));
}

// ---- UI-WEB-296 UI-PAL-11: read from the resolved states, an own state replaces an inherited one of the same name whole ---------------------------
{
  const root = world();
  declare(root, { pressed: { right: 7, bottom: 4 }, secondary: { bottom: 10 } });
  const dir = 'src/ui/base/controls/togw';
  put(root, `${dir}/design/togw.css`, '.tog { }\n');
  for (const name of ['secondary', 'pressed']) put(root, `${dir}/design/samples/${name}.html`, `<!doctype html>\n<div data-ds="DS-TOGW@1" class="tog">x</div>\n`);
  put(root, `${dir}/design/togw.json`, {
    level: 'base', id: 'DS-TOGW', version: 1, extends: 'DS-TOG@1', sizes: [], variants: [], events: [], textSlots: [], styles: [`${dir}/design/togw.css`],
    states: [
      { name: 'secondary', sample: `${dir}/design/samples/secondary.html`, shotOutset: { top: 3 } },
      { name: 'pressed', sample: `${dir}/design/samples/pressed.html` },
    ],
  });
  storybook(root, {});
  compare(root, ['DS-TOGW']);
  eq('UI-WEB-296 UI-PAL-11 an own state with a shotOutset has that one, and an own state with none has none: it does not take the inherited one',
    [`sample pressed.html DS-TOGW ${side({})}`, `sample secondary.html DS-TOGW ${side({ top: 3 })}`].join('\n'), calls(root).join('\n'));
}

// ---- UI-WEB-298 UI-WEB-30: a bad value is exit 2 naming the element, the state and the key, and nothing is compared ---------------------------
{
  const BAD = [
    ['a string', 'big'],
    ['a number', 8],
    ['null', null],
    ['an array', [1, 2, 3, 4]],
    ['an unknown side', { middle: 3 }],
    ['an unknown side beside a valid one', { top: 1, inline: 2 }],
    ['a negative side', { top: -1 }],
    ['a side that is not an integer', { right: 1.5 }],
    ['a side that is a string', { bottom: '3' }],
    ['a side that is null', { left: null }],
  ];
  for (const [what, value] of BAD) {
    const root = world();
    declare(root, { pressed: value });
    storybook(root, {});
    const r = compare(root, ['DS-TOG']);
    eq(`UI-WEB-298 UI-WEB-30 a shotOutset that is ${what} exits 2`, 2, r.status);
    check(`UI-WEB-298 a shotOutset that is ${what}: one message naming the element, the state and the key`,
      r.stderr.trim().split('\n').length === 1 && r.stderr.includes('element DS-TOG, state "pressed", key "shotOutset"'), r.stderr);
    eq(`UI-WEB-298 a shotOutset that is ${what}: no image is rendered or compared`, '', calls(root).join('\n'));
    eq(`UI-WEB-298 a shotOutset that is ${what}: nothing is printed as a finding`, '', r.stdout.trim());
    eq(`UI-WEB-298 a shotOutset that is ${what}: nothing is written to --out`, false, fs.existsSync(path.join(root, 'result')));
  }
}

finish('a shotOutset of a state reaches the renderer for the sample and the story (the maximum per side for a combination, an own state replacing an inherited one whole), and a bad value is exit 2 naming the element, the state and the key, with nothing compared');
