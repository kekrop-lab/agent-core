// tests/lib/ui-rn-screenshots-cases.cjs — the cases of tests/ui-rn-screenshots.test.sh (facts UI-RN-16, UI-RN-18..23,
// UI-RN-34): `select` (which elements a run covers) and `compare` (samples, baselines and stories) of
// stack/ui-react-native, run against throwaway git repositories and the browser-free renderer of
// tests/lib/fake-rn-renderer.cjs. The comparison engine and the PNG reader are those of stack/ui that stack/ui-web
// shares; their own cases are in tests/lib/ui-web-screenshots-cases.cjs. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-rn-fixture.cjs');

const SCRIPT = path.join(fx.repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-screenshots.cjs');
const png = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const FAKE = path.join(__dirname, 'fake-rn-renderer.cjs');
const SKIPPED = 'ui-rn-screenshots: skipped (no affected element)';
const ALL = 'DS-BTN\nDS-CARD\nDS-LONE';

function shots(root, args, env) { return run(SCRIPT, ['--root', root].concat(args), { env: Object.assign({}, process.env, env || {}) }); }
const out = (r) => r.stdout.trim();

// ---- UI-RN-21, UI-RN-22: select ---------------------------------------------------------------------------------
function repoProject() {
  const root = fx.project({ layer: false });
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'base');
  fx.git(root, 'checkout', '-q', '-b', 'feature');
  return root;
}
function change(root, rel, text) {
  put(root, rel, text);
  fx.commitAll(root, `change ${rel}`);
}
{
  const root = repoProject();
  eq('UI-RN-22 no change: the single skipped line', SKIPPED, out(shots(root, ['select', '--target', 'main'])));
  eq('UI-RN-22 the skipped line exits 0', 0, shots(root, ['select', '--target', 'main']).status);
  change(root, 'README.md', 'changed\n');
  eq('UI-RN-22 a change outside every UI root is no element: skipped', SKIPPED, out(shots(root, ['select', '--target', 'main'])));
  change(root, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn + 1;\n");
  eq('UI-RN-21 a changed component selects the elements it declares, one ID per line', 'DS-CARD', out(shots(root, ['select', '--target', 'main'])));
  change(root, 'src/btn/btn.tsx', '// implements DS-BTN@1\nexport const Btn = 2;\n');
  eq('UI-RN-21 the closure over composition adds the elements of the composing component, in byte order', 'DS-BTN\nDS-CARD', out(shots(root, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  change(root, 'src/ui/base/controls/lone/design/lone.styles.ts', 'export const x = { color: 1 };\n');
  eq('UI-RN-21 a changed *.styles.ts file selects its element though no component declares it', 'DS-LONE', out(shots(root, ['select', '--target', 'main'])));
}
{
  // UI-WEB-100: a derived element is selected by a change to any of its resolved styles, but by a change to its own
  // samples only; the base's sample is never a file of the derived element.
  const root = fx.project({ layer: false });
  const btn = JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8'));
  put(root, 'src/ui/base/controls/derived/design/derived.styles.ts', 'export const x = { color: 1 };\n');
  put(root, 'src/ui/base/controls/derived/design/samples/default.sample.tsx', 'export default () => <View testID="DS-DERIVED" data-fake="7,7,7" />;\n');
  put(root, 'src/ui/base/controls/derived/design/derived.json', JSON.stringify({
    level: 'base', id: 'DS-DERIVED', version: 1, extends: `DS-BTN@${btn.version}`, sizes: [], variants: [],
    states: [{ name: 'default', sample: 'src/ui/base/controls/derived/design/samples/default.sample.tsx' }], events: [], textSlots: [], styles: ['src/ui/base/controls/derived/design/derived.styles.ts'],
  }));
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'base');
  fx.git(root, 'checkout', '-q', '-b', 'feature');
  change(root, 'src/ui/base/controls/btn/design/btn.styles.ts', 'export const x = { color: 1 };\n');
  eq('UI-WEB-100 UI-RN-21 a changed style of the base selects the derived element too', 'DS-BTN\nDS-CARD\nDS-DERIVED', out(shots(root, ['select', '--target', 'main'])));
  const sampleRoot = fx.project({ layer: false });
  put(sampleRoot, 'src/ui/base/controls/derived/design/derived.styles.ts', 'export const x = { color: 1 };\n');
  put(sampleRoot, 'src/ui/base/controls/derived/design/samples/default.sample.tsx', 'export default () => <View testID="DS-DERIVED" data-fake="7,7,7" />;\n');
  put(sampleRoot, 'src/ui/base/controls/derived/design/derived.json', fs.readFileSync(path.join(root, 'src/ui/base/controls/derived/design/derived.json'), 'utf8'));
  fx.git(sampleRoot, 'init', '-q', '-b', 'main');
  fx.commitAll(sampleRoot, 'base');
  fx.git(sampleRoot, 'checkout', '-q', '-b', 'feature');
  change(sampleRoot, 'src/ui/base/controls/btn/design/samples/hover.sample.tsx', 'export default () => <View testID="DS-BTN@1" data-fake="9,9,9" />;\n');
  // UI-AFF-14: a changed file in the design subfolder of the base also seeds the base's components, so DS-CARD, which
  // composes them, is selected; the derived element is still not selected by it (UI-PAL-12).
  eq('UI-WEB-100 UI-RN-21 a changed sample of the base does not select the derived element', 'DS-BTN\nDS-CARD', out(shots(sampleRoot, ['select', '--target', 'main'])));
  change(sampleRoot, 'src/ui/base/controls/derived/design/samples/default.sample.tsx', 'export default () => <View testID="DS-DERIVED" data-fake="7,7,7" />;\n'.replace('7,7,7', '8,8,8'));
  eq('UI-WEB-100 UI-RN-21 a changed own sample selects the derived element', 'DS-BTN\nDS-CARD\nDS-DERIVED', out(shots(sampleRoot, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  change(root, 'src/ui/base/controls/lone/design/samples/default.sample.tsx', 'export default () => <View testID="DS-LONE@1" data-fake="9,9,9" />;\n');
  eq('UI-RN-21 a changed *.sample.tsx file selects its element though no component declares it', 'DS-LONE', out(shots(root, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  change(root, '.claude/ui-react-native.json', '{"viewport":"800x600"}\n');
  eq('UI-RN-21 a changed React Native config selects every element', ALL, out(shots(root, ['select', '--target', 'main'])));
}
{
  // UI-SCB-3: a file added, edited or deleted anywhere in the design/ subfolder of a base element or a block selects that
  // element; one in a screen or a layout selects none; one in no entity folder selects nothing by this rule.
  const LONE = 'src/ui/base/controls/lone/design';
  const SCREEN = 'src/features/shop/screens/home/design';
  const withBaselines = () => {
    const root = fx.project({ layer: false });
    put(root, `${LONE}/baselines/default.png`, 'old');
    put(root, `${SCREEN}/baselines/default.png`, 'old');
    fx.git(root, 'init', '-q', '-b', 'main');
    fx.commitAll(root, 'base');
    fx.git(root, 'checkout', '-q', '-b', 'feature');
    return root;
  };
  const edited = withBaselines();
  change(edited, `${LONE}/baselines/default.png`, 'new');
  eq('UI-SCB-3 UI-RN-21 an edited baseline selects its element though nothing else changed', 'DS-LONE', out(shots(edited, ['select', '--target', 'main'])));
  const added = withBaselines();
  change(added, `${LONE}/baselines/hover.png`, 'x');
  eq('UI-SCB-3 UI-RN-21 an added baseline selects its element', 'DS-LONE', out(shots(added, ['select', '--target', 'main'])));
  const deleted = withBaselines();
  fs.rmSync(path.join(deleted, `${LONE}/baselines/default.png`));
  fx.commitAll(deleted, 'delete');
  eq('UI-SCB-3 UI-RN-21 a deleted baseline selects its element', 'DS-LONE', out(shots(deleted, ['select', '--target', 'main'])));
  // Whatever the file is and however deep it lies in the design subfolder, the element is selected.
  for (const rel of [`${LONE}/notes.txt`, `${LONE}/samples/notes.md`, `${LONE}/baselines/archive/old.png`]) {
    const any = withBaselines();
    change(any, rel, 'x');
    eq(`UI-SCB-3 a changed file ${rel.slice(LONE.length + 1)} in the design subfolder selects the element`, 'DS-LONE', out(shots(any, ['select', '--target', 'main'])));
  }
  // A baseline of a base element that a component composes still selects the element itself.
  const composed = withBaselines();
  change(composed, 'src/ui/base/controls/btn/design/baselines/hover.png', 'x');
  check('UI-SCB-3 a baseline of DS-BTN selects DS-BTN', out(shots(composed, ['select', '--target', 'main'])).split('\n').includes('DS-BTN'), out(shots(composed, ['select', '--target', 'main'])));
  const screen = withBaselines();
  change(screen, `${SCREEN}/baselines/default.png`, 'new');
  eq('UI-SCB-3 UI-AFF-27 a changed baseline in the design subfolder of a screen selects no element', SKIPPED, out(shots(screen, ['select', '--target', 'main'])));
  change(screen, `${SCREEN}/home.styles.ts`, 'export const root = { flex: 2 };\n');
  eq('UI-SCB-3 UI-AFF-27 a changed stylesheet of a screen selects no element either', SKIPPED, out(shots(screen, ['select', '--target', 'main'])));
  const old = withBaselines();
  change(old, 'design/screenshots/DS-LONE/default.png', 'x');
  eq('UI-SCB-3 a file of the old baselines directory selects nothing: the layout is not read (UI-SCB-1)', SKIPPED, out(shots(old, ['select', '--target', 'main'])));
  const moved = withBaselines();
  put(moved, '.claude/ui-react-native.json', { baselines: 'shots' });
  fx.commitAll(moved, 'config');
  const refused = shots(moved, ['select', '--target', 'main']);
  eq('UI-RN-66 the key baselines of the old layout is a usage error of select', 2, refused.status);
}
for (const [label, rel, text] of [
  ['a token change', 'design/tokens/t.json', '{"a":{"$value":"2","$type":"number"}}'],
  ['a global base file', 'design/style/reset.styles.ts', 'export const reset = { x: 1 };\n'],
  ['a style file no element lists', 'design/style/unlisted.styles.ts', 'export const x = { y: 1 };\n'],
  ['a changed story file', 'src/btn/btn.stories.tsx', 'export default { changed: true };\n'],
]) {
  const root = repoProject();
  change(root, rel, text);
  eq(`UI-RN-21 UI-RN-24 ${label} is a full run: every element of the palette`, ALL, out(shots(root, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  change(root, 'src/btn/btn.stories.tsx', "import './btn';\nexport default { changed: true };\n");
  eq('UI-RN-21 UI-RN-24 UI-AFF-28 a changed story file that imports a component selects that component, and its composer, not every element (a story reaching none stays a full run)', 'DS-BTN\nDS-CARD', out(shots(root, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  eq('UI-RN-21 --full selects every element of the palette', ALL, out(shots(root, ['select', '--full'])));
  const noGit = fx.project({ layer: false });
  eq('UI-RN-21 --full needs no git history', ALL, out(shots(noGit, ['select', '--full'])));
  const emptyPalette = tmp('ui-rn-empty');
  put(emptyPalette, '.claude/ui-affected.json', { tokens: ['design/tokens'], roots: ['design/style'] });
  eq('UI-RN-22 an empty palette is an empty set: skipped', SKIPPED, out(shots(emptyPalette, ['select', '--full'])));
  eq('UI-RN-21 select needs --target or --full', 2, shots(root, ['select']).status);
  eq('UI-RN-21 an unknown command is a usage error', 2, shots(root, ['review']).status);
}

// UI-RN-23: the affected config must cover the tokens and the style directories of the React Native config
{
  const cases = [
    ['no affected config', null, 'tokens'],
    ['tokens missing', { roots: ['design/style'] }, 'tokens'],
    ['tokens entry too deep', { tokens: ['design/tokens/colors'], roots: ['design/style'] }, 'tokens'],
    ['roots missing', { tokens: ['design/tokens'] }, 'roots'],
    ['roots entry elsewhere', { tokens: ['design/tokens'], roots: ['design/styles'] }, 'roots'],
  ];
  for (const [label, conf, key] of cases) {
    const root = fx.project({ layer: false });
    fs.rmSync(path.join(root, '.claude/ui-affected.json'));
    if (conf !== null) put(root, '.claude/ui-affected.json', conf);
    for (const args of [['select', '--full'], ['select', '--target', 'main']]) {
      const r = shots(root, args);
      eq(`UI-RN-23 ${label} exits 2 (${args[1]})`, 2, r.status);
      check(`UI-RN-23 ${label} names the key and the React Native config (${args[1]})`, r.stderr.includes(`key "${key}"`) && r.stderr.includes('.claude/ui-react-native.json') && r.stderr.trim().split('\n').length === 1, r.stderr);
    }
  }
  const moved = fx.project({ layer: false });
  put(moved, '.claude/ui-react-native.json', { style: 'assets/style', tokens: 'assets/tokens' });
  eq('UI-RN-23 the directories come from the React Native config', 2, shots(moved, ['select', '--full']).status);
  put(moved, '.claude/ui-affected.json', { tokens: ['assets/tokens'], roots: ['assets/style'] });
  eq('UI-RN-23 covering the configured directories passes', ALL, out(shots(moved, ['select', '--full'])));
}

// Reuse, not a second implementation (UI-RN-20, UI-RN-21): the script is a profile over the engine shared with the web layer.
{
  const src = fs.readFileSync(SCRIPT, 'utf8');
  check('UI-RN-20 the script is the shared engine of stack/ui with the React Native profile', src.includes("require('../../ui/tooling/ui-screenshots-core.cjs')") && src.split('\n').length < 40, src.split('\n').length);
  const web = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs'), 'utf8');
  check('UI-RN-20 the web script uses the same engine', web.includes("require('../../ui/tooling/ui-screenshots-core.cjs')"));
  check('UI-RN-21 the layer holds no PNG reader, no selection and no linkage reader of its own', fs.readdirSync(path.join(fx.repo, 'stack', 'ui-react-native', 'tooling')).every((f) => !/png|affected|linkage/.test(f)));
}

// ---- compare ---------------------------------------------------------------------------------------------------------
function compareProject(sb) {
  const root = fx.project({ layer: false });
  fx.storybook(root, sb);
  return root;
}
function allElements(root) {
  const file = path.join(root, 'elements.txt');
  fs.writeFileSync(file, 'DS-BTN\nDS-CARD\nDS-LONE\n');
  return file;
}
function compare(root, args, env) {
  return shots(root, ['compare', '--elements', allElements(root), '--out', path.join(root, 'result'), '--renderer', FAKE].concat(args || []), env);
}
function listing(dir) {
  const files = [];
  const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(d, e.name), r); else files.push(r); } };
  if (fs.existsSync(dir)) walk(dir, '');
  return files.sort().join(' ');
}
const pixel = (file) => Array.from(png.decode(fs.readFileSync(file)).rows[0].subarray(0, 3)).join(',');
const adoptBaselines = (root) => fx.adopt(root, path.join(root, 'result'));

{
  const root = compareProject();
  const first = compare(root, [], { UI_WEB_FAKE_LOG: path.join(root, 'fake.log') });
  eq('UI-RN-20 no baseline: every state is a MISSING-BASELINE line, in byte order', 'MISSING-BASELINE DS-BTN default\nMISSING-BASELINE DS-BTN hover\nMISSING-BASELINE DS-CARD default\nMISSING-BASELINE DS-LONE default', out(first));
  eq('UI-RN-20 findings exit 1', 1, first.status);
  eq('UI-RN-18 UI-SCB-2 the proposed baselines are written to --out as <ID>/<state>.png (a screen has none)', 'DS-BTN/default.png DS-BTN/hover.png DS-CARD/default.png DS-LONE/default.png stories/src/btn/btn.tsx/DS-BTN/default.png stories/src/btn/btn.tsx/DS-BTN/hover.png stories/src/card/card.tsx/DS-CARD/default.png', listing(path.join(root, 'result')));
  eq('UI-RN-18 a proposed baseline is the rendering of its sample', '255,0,0', pixel(path.join(root, 'result/DS-BTN/default.png')));
  eq('UI-RN-18 UI-SCB-2 no design/baselines folder of an entity is written by the run', '', listing(path.join(root, 'src')).split(' ').filter((f) => f.includes('/design/baselines/')).join(' '));
  check('UI-RN-19 the renderer got the viewport of the React Native config', fs.readFileSync(path.join(root, 'fake.log'), 'utf8').startsWith('viewport 640x480\n'), fs.readFileSync(path.join(root, 'fake.log'), 'utf8'));
  check('UI-RN-19 the sample is found by its testID: the renderer was asked for each sample file', fs.readFileSync(path.join(root, 'fake.log'), 'utf8').includes('sample default.sample.tsx DS-BTN'));

  adoptBaselines(root);
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  const clean = compare(root);
  eq('UI-RN-20 a clean run prints one OK line with the number of images compared: 4 samples, 3 stories', 'ui-rn-screenshots: OK (7 images)', out(clean));
  eq('UI-RN-20 a clean run exits 0', 0, clean.status);
}
{
  // UI-WEB-99: a derived element is enumerated through its resolved states, each rendered from its OWN sample; an
  // inherited state it gives no sample for is a MISSING-SAMPLE finding from the React Native compare too.
  const root = compareProject();
  const btn = JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8'));
  put(root, 'src/ui/base/controls/derived/design/samples/default.sample.tsx', 'export default () => <View testID="DS-DERIVED" data-fake="7,7,7" />;\n');
  put(root, 'src/ui/base/controls/derived/design/derived.json', JSON.stringify({
    level: 'base', id: 'DS-DERIVED', version: 1, extends: `DS-BTN@${btn.version}`, sizes: [], variants: [],
    states: [{ name: 'default', sample: 'src/ui/base/controls/derived/design/samples/default.sample.tsx' }], events: [], textSlots: [], styles: btn.styles,
  }));
  const elements = path.join(root, 'derived.txt');
  fs.writeFileSync(elements, 'DS-DERIVED\n');
  const r = shots(root, ['compare', '--elements', elements, '--out', path.join(root, 'result'), '--renderer', FAKE]);
  eq('UI-RN-20 UI-WEB-99 a derived element: its own state is rendered from its own sample, the inherited state it does not redefine is MISSING-SAMPLE', 'MISSING-BASELINE DS-DERIVED default\nMISSING-SAMPLE DS-DERIVED hover', out(r));
  eq('UI-RN-20 UI-WEB-99 the findings fail the run', 1, r.status);
  eq('UI-WEB-99 the sample of the base is never rendered for the derived element', 'DS-DERIVED/default.png', listing(path.join(root, 'result')));
}
{
  // UI-RN-76, UI-PAL-22: a state that a derived element drops is no resolved state, so `compare` enumerates nothing for it, as the web check does
  // (UI-WEB-440); the state that a further element declares again is an ordinary own state of that element.
  const root = compareProject();
  const btn = JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8'));
  const sample = (dir, id, name, color) => { put(root, `${dir}/design/samples/${name}.sample.tsx`, `export default () => <View testID="${id}" data-fake="${color}" />;\n`); return `${dir}/design/samples/${name}.sample.tsx`; };
  const dd = 'src/ui/base/controls/ds-dropper';
  const kid = 'src/ui/base/controls/ds-kid';
  const spec = (id, extendsId, dir, states, over) => put(root, `${dir}/design/${id.toLowerCase()}.json`, JSON.stringify({
    level: 'base', id, version: 1, extends: extendsId, sizes: [], variants: [], states, events: [], textSlots: [], styles: btn.styles, ...over,
  }));
  const only = (id) => { const f = path.join(root, 'drop-elements.txt'); fs.writeFileSync(f, `${id}\n`); return f; };
  const run1 = (id) => { fs.rmSync(path.join(root, 'result'), { recursive: true, force: true }); return shots(root, ['compare', '--elements', only(id), '--out', path.join(root, 'result'), '--renderer', FAKE]); };
  const defaults = (dir, id) => [{ name: 'default', sample: sample(dir, id, 'default', '7,7,7') }];
  spec('DS-DROPPER', `DS-BTN@${btn.version}`, dd, defaults(dd, 'DS-DROPPER'), {});
  eq('UI-RN-76 UI-WEB-99 without the key the inherited state with no sample of its own is MISSING-SAMPLE', 'MISSING-BASELINE DS-DROPPER default\nMISSING-SAMPLE DS-DROPPER hover', out(run1('DS-DROPPER')));
  spec('DS-DROPPER', `DS-BTN@${btn.version}`, dd, defaults(dd, 'DS-DROPPER'), { dropStates: ['hover'] });
  const dropped = run1('DS-DROPPER');
  eq('UI-RN-76 the dropped state gives no MISSING-SAMPLE, MISSING-BASELINE or MISSING-STORY', 'MISSING-BASELINE DS-DROPPER default', out(dropped));
  eq('UI-RN-76 the run renders the sample of the state that is left and nothing of the dropped one', 'DS-DROPPER/default.png', listing(path.join(root, 'result')));
  spec('DS-KID', 'DS-DROPPER@1', kid, defaults(kid, 'DS-KID'), {});
  eq('UI-RN-76 UI-PAL-27 an element that extends the dropping one has the dropped state no more', 'MISSING-BASELINE DS-KID default', out(run1('DS-KID')));
  spec('DS-KID', 'DS-DROPPER@1', kid, [...defaults(kid, 'DS-KID'), { name: 'hover', sample: sample(kid, 'DS-KID', 'hover', '9,9,9') }], {});
  eq('UI-RN-76 UI-PAL-27 a state declared again is enumerated with the sample of its own', 'MISSING-BASELINE DS-KID default\nMISSING-BASELINE DS-KID hover', out(run1('DS-KID')));
  eq('UI-RN-76 and rendered from that sample', 'DS-KID/default.png DS-KID/hover.png', listing(path.join(root, 'result')));
}
{
  // STALE-BASELINE and MISMATCH
  const root = compareProject();
  compare(root);
  adoptBaselines(root);
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  put(root, 'src/ui/base/controls/btn/design/samples/hover.sample.tsx', 'export default () => <View testID="DS-BTN@1" data-fake="201,0,0" />;\n');
  eq('UI-RN-20 a sample that differs from its baseline is STALE-BASELINE', 'STALE-BASELINE DS-BTN hover max-delta=1 pixels=16', out(compare(root)));
  eq('UI-RN-18 the difference image of the sample is written', true, listing(path.join(root, 'result')).includes('diff/DS-BTN/hover.png'));
  eq('UI-RN-18 the committed baseline stays the old rendering until the Designer replaces it', '200,0,0', pixel(path.join(root, 'src/ui/base/controls/btn/design/baselines/hover.png')));
  adoptBaselines(root);
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  eq('UI-RN-20 the component that no longer equals the new baseline is a MISMATCH', 'MISMATCH src/btn/btn.tsx DS-BTN hover', out(compare(root)));
  fx.storybook(root, { 'btn--hover': { color: '201,0,0' } });
  eq('UI-RN-20 a MISMATCH is cleared by changing the component', 'ui-rn-screenshots: OK (7 images)', out(compare(root)));
}
{
  // MISSING-STORY and NO-ROOT, sorted together
  const root = compareProject({ 'btn--hover': null });
  compare(root);
  adoptBaselines(root);
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  eq('UI-RN-20 UI-RN-15 a state without a story of the component is MISSING-STORY', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', out(compare(root)));
  fx.storybook(root, { 'btn--hover': null, 'card--default': { color: null } });
  eq('UI-RN-19 a story page without the tagged element is NO-ROOT naming the story file, sorted with the missing story', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover\nNO-ROOT src/card/card.stories.tsx DS-CARD default', out(compare(root)));
  fx.storybook(root, {});
  put(root, 'src/ui/base/controls/lone/design/samples/default.sample.tsx', 'export default () => <View data-fake="1,1,1" />;\n');
  eq('UI-RN-19 a sample page without the tagged element is NO-ROOT naming the sample file', 'NO-ROOT src/ui/base/controls/lone/design/samples/default.sample.tsx DS-LONE default', out(compare(root)));
  put(root, 'src/ui/base/controls/lone/design/samples/default.sample.tsx', 'export default () => <View testID="DS-LONER" data-fake="1,1,1" />;\n');
  eq('UI-RN-19 an ID that only starts with the element ID is another element', 'NO-ROOT src/ui/base/controls/lone/design/samples/default.sample.tsx DS-LONE default', out(compare(root)));
}

// UI-SCB-2, UI-RN-67: no option writes a baseline, and --out inside the design/baselines folder of any entity is refused
{
  const root = compareProject();
  const BTN = 'src/ui/base/controls/btn/design/baselines';
  const SCREEN = 'src/features/shop/screens/home/design/baselines';
  const written = () => listing(path.join(root, 'src')).split(' ').filter((f) => f.includes('/design/baselines/')).join(' ');
  for (const dir of [BTN, `${BTN}/default.png`, `${BTN}/new`, SCREEN, 'src/ui/base/controls/lone/design/baselines/deep/er']) {
    const r = shots(root, ['compare', '--elements', allElements(root), '--out', path.join(root, dir), '--renderer', FAKE]);
    eq(`UI-SCB-2 UI-RN-67 --out inside the baselines folder of an entity (${dir}) exits 2`, 2, r.status);
    check(`UI-SCB-2 the refusal is one message that names the folder (${dir})`, r.stderr.trim().split('\n').length === 1 && /inside the baselines folder src\/[a-z/-]+\/design\/baselines of an entity/.test(r.stderr), r.stderr);
  }
  eq('UI-SCB-2 the refused runs wrote nothing', '', written());
  // The refusal is by the baselines folder of an entity: a sibling of it, the design subfolder itself and a folder named
  // baselines elsewhere run (MISSING-BASELINE findings, exit 1).
  for (const dir of ['src/ui/base/controls/btn/design/out', 'src/ui/base/controls/btn/design', 'build/baselines', 'design/baselines']) {
    eq(`UI-SCB-2 an --out that is no baselines folder of an entity (${dir}) is allowed`, 1, shots(root, ['compare', '--elements', allElements(root), '--out', path.join(root, dir), '--renderer', FAKE]).status);
  }
  const moved = compareProject();
  put(moved, '.claude/ui-react-native.json', { baselines: 'shots', viewport: '640x480' });
  eq('UI-RN-66 the key baselines of the old layout is a usage error of compare', 2, shots(moved, ['compare', '--elements', allElements(moved), '--out', path.join(moved, 'shots'), '--renderer', FAKE]).status);
  const script = fs.readFileSync(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screenshots-core.cjs'), 'utf8');
  check('UI-SCB-2 the engine has no option that names a baseline to write', !/--baseline|--update|--accept|--approve/.test(script));
  eq('UI-RN-18 compare without --out is a usage error', 2, shots(root, ['compare', '--elements', allElements(root)]).status);
}

// UI-SCB-1: the baseline of a state is design/baselines/<state>.png of the entity folder, and no other place is read
{
  const root = compareProject();
  put(root, 'design/screenshots/DS-BTN/default.png', 'x');
  put(root, 'src/ui/base/controls/btn/design/baselines/hover.png', 'not-a-png');
  put(root, 'src/ui/base/controls/btn/design/baselines/other-name.png', 'a file that is no state of the passport is judged by nothing');
  eq('UI-SCB-1 a baseline is read from the design/baselines folder of the entity only: the old directory gives none, a baseline that is no PNG is a stale one, a file of no state is not an error',
    'MISMATCH src/btn/btn.tsx DS-BTN hover\nMISSING-BASELINE DS-BTN default\nMISSING-BASELINE DS-CARD default\nMISSING-BASELINE DS-LONE default\nSTALE-BASELINE DS-BTN hover', out(compare(root)));
  const lonePng = fs.readFileSync(path.join(root, 'result/DS-LONE/default.png'));
  put(root, 'src/ui/base/controls/lone/design/baselines/default.png', lonePng);
  check('UI-SCB-1 the baseline of an element is found in the folder of its own entity: DS-LONE has one now, DS-CARD still has none',
    !out(compare(root)).includes('MISSING-BASELINE DS-LONE') && out(compare(root)).includes('MISSING-BASELINE DS-CARD default'), out(compare(root)));
}

// UI-RN-34: --renderer is the only seam, and no environment variable selects a renderer
{
  const root = compareProject();
  const noFlag = shots(root, ['compare', '--elements', allElements(root), '--out', path.join(root, 'result')], { UI_RN_RENDERER: FAKE, UI_WEB_RENDERER: FAKE, RENDERER: FAKE, UI_RN_FAKE_RENDERER: FAKE });
  check('UI-RN-34 without the flag the real browser is used whatever the environment says: the run needs Playwright and fails or finds no stub', noFlag.status === 1 && /Playwright is not installed|browser cannot start/.test(noFlag.stderr), noFlag.stderr + noFlag.stdout);
  const core = fs.readFileSync(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screenshots-core.cjs'), 'utf8');
  const layerSources = fs.readdirSync(path.join(fx.repo, 'stack', 'ui-react-native', 'tooling')).map((f) => fs.readFileSync(path.join(fx.repo, 'stack', 'ui-react-native', 'tooling', f), 'utf8')).join('\n') + core;
  check('UI-RN-34 no source of the layer reads an environment variable that names a renderer', !/process\.env\.[A-Z_]*RENDERER/.test(layerSources));
  const rel = path.relative(root, FAKE);
  const relative = run(SCRIPT, ['--root', root, 'compare', '--elements', allElements(root), '--out', path.join(root, 'result'), '--renderer', rel], { cwd: root });
  eq('UI-RN-34 a relative --renderer path is resolved from the current directory', 1, relative.status);
  check('UI-RN-34 and the module it names is the one loaded', relative.stdout.includes('MISSING-BASELINE DS-BTN default'), relative.stdout + relative.stderr);
}

// The sample stories (UI-RN-16, UI-RN-19): ui-rn-samples.cjs writes one story per sample, named after its path
{
  const root = fx.project({ layer: false });
  const r = run(path.join(fx.repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-samples.cjs'), ['--root', root]);
  eq('UI-RN-19 the samples command succeeds', 0, r.status);
  eq('UI-RN-19 it reports the number of samples', 'ui-rn-samples: wrote .ui-rn-samples/samples.stories.tsx (4 samples)', r.stdout.trim());
  const text = fs.readFileSync(path.join(root, '.ui-rn-samples/samples.stories.tsx'), 'utf8');
  check('UI-RN-16 each sample is imported by a path relative to the generated directory and rendered without props', text.includes('import Sample0 from "../src/ui/base/controls/btn/design/samples/default.sample";') && text.includes('render: () => <Sample0 />'));
  check('UI-RN-19 each story is named after the sample\'s repository path, which the renderer looks up', text.includes('name: "src/ui/base/controls/btn/design/samples/default.sample.tsx"') && text.includes('name: "src/ui/base/controls/lone/design/samples/default.sample.tsx"'));
  eq('UI-RN-19 the output is the same every run', text, (() => { run(path.join(fx.repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-samples.cjs'), ['--root', root]); return fs.readFileSync(path.join(root, '.ui-rn-samples/samples.stories.tsx'), 'utf8'); })());
  put(root, 'src/ui/base/controls/bad/design/bad.json', '{ nope');
  eq('UI-RN-19 a malformed palette is not turned into stories', 2, run(path.join(fx.repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-samples.cjs'), ['--root', root]).status);
}
{
  const { sampleStoryId } = require(path.join(fx.repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-renderer.cjs'));
  const root = tmp('ui-rn-index');
  put(root, 'sb/index.json', { v: 5, entries: {
    'ui-rn-samples--sample0': { type: 'story', id: 'ui-rn-samples--sample0', name: 'src/ui/base/controls/btn/design/samples/default.sample.tsx', importPath: './.ui-rn-samples/samples.stories.tsx' },
    'other--x': { type: 'story', id: 'other--x', name: 'src/ui/base/controls/btn/design/samples/default.sample.tsx', importPath: './src/x.stories.tsx' },
  } });
  eq('UI-RN-19 the renderer finds a sample story by name inside the generated file only', 'ui-rn-samples--sample0', sampleStoryId(path.join(root, 'sb'), 'src/ui/base/controls/btn/design/samples/default.sample.tsx'));
  eq('UI-RN-19 a sample with no generated story is not found', null, sampleStoryId(path.join(root, 'sb'), 'design/samples/none.sample.tsx'));
}

{
  // UI-RN-19, UI-RN-20, UI-RN-3: the react-native-web leg compares within the bounded tolerance (default 8 levels, 0.1%),
  // read from channelTolerance / pixelTolerance.
  const SPOT = path.join(__dirname, 'spot-renderer.cjs');
  const conf = (root, config) => { if (config !== undefined) put(root, '.claude/ui-react-native.json', Object.assign({ viewport: '640x480' }, config)); };
  const lone = (root, config) => {
    conf(root, config);
    fs.writeFileSync(path.join(root, 'lone.txt'), 'DS-LONE\n');
    return shots(root, ['compare', '--elements', path.join(root, 'lone.txt'), '--out', path.join(root, 'result'), '--renderer', SPOT]);
  };
  const sample = (root, attrs) => put(root, 'src/ui/base/controls/lone/design/samples/default.sample.tsx', `export default () => <View testID="DS-LONE@1" ${attrs} />;\n`);
  const adopted = (config) => {
    const root = compareProject();
    sample(root, 'data-fake="10,20,30"');
    lone(root, config);
    adoptBaselines(root);
    fs.rmSync(path.join(root, 'result'), { recursive: true });
    return root;
  };
  const stale = (attrs, config) => { const root = adopted(config); sample(root, attrs); const r = lone(root, config); return `${r.status} ${out(r)}`; };

  eq('UI-RN-19 with no config, one pixel 8 levels off passes', '0 ui-rn-screenshots: OK (1 images)', stale('data-spots="1:8"'));
  eq('UI-RN-19 UI-RN-20 with no config, one pixel 9 levels off is a STALE-BASELINE with the delta and the count', '1 STALE-BASELINE DS-LONE default max-delta=9 pixels=1', stale('data-spots="1:9"'));
  eq('UI-RN-19 UI-RN-20 with no config, 11 of 10000 pixels one level off is a STALE-BASELINE', '1 STALE-BASELINE DS-LONE default max-delta=1 pixels=11', stale('data-spots="11:1"'));
  eq('UI-RN-19 with no config, 10 of 10000 pixels one level off passes', '0 ui-rn-screenshots: OK (1 images)', stale('data-spots="10:1"'));
  eq('UI-RN-3 UI-RN-19 both keys 0 compare exactly: one pixel one level off is a STALE-BASELINE', '1 STALE-BASELINE DS-LONE default max-delta=1 pixels=1', stale('data-spots="1:1"', { channelTolerance: 0, pixelTolerance: 0 }));
  eq('UI-RN-3 a channelTolerance of 20 lets a pixel 20 levels off pass', '0 ui-rn-screenshots: OK (1 images)', stale('data-spots="1:20"', { channelTolerance: 20 }));
  eq('UI-RN-3 a pixelTolerance of 0.01 lets 100 of 10000 pixels one level off pass', '0 ui-rn-screenshots: OK (1 images)', stale('data-spots="100:1"', { pixelTolerance: 0.01 }));
  eq('UI-RN-3 the keys are read together: pixelTolerance 0 with the default channels still fails on one pixel', '1 STALE-BASELINE DS-LONE default max-delta=1 pixels=1', stale('data-spots="1:1"', { pixelTolerance: 0 }));
  for (const [config, why] of [[{ channelTolerance: 255, pixelTolerance: 1 }, '255 and 1'], [{}, 'the defaults'], [{ channelTolerance: 0, pixelTolerance: 0 }, '0 and 0']]) {
    eq(`UI-RN-19 UI-RN-20 a size mismatch is a STALE-BASELINE without delta or count under ${why}`, '1 STALE-BASELINE DS-LONE default', stale('data-size="101x100"', config));
  }
  // The keys are validated on every command, and the message names the key.
  for (const [config, key] of [[{ channelTolerance: 256 }, 'channelTolerance'], [{ channelTolerance: -1 }, 'channelTolerance'], [{ channelTolerance: 1.5 }, 'channelTolerance'], [{ channelTolerance: '8' }, 'channelTolerance'], [{ channelTolerance: null }, 'channelTolerance'],
    [{ pixelTolerance: 1.5 }, 'pixelTolerance'], [{ pixelTolerance: -0.1 }, 'pixelTolerance'], [{ pixelTolerance: '0.1' }, 'pixelTolerance'], [{ pixelTolerance: true }, 'pixelTolerance']]) {
    const root = compareProject();
    conf(root, config);
    const label = JSON.stringify(config);
    fs.writeFileSync(path.join(root, 'lone.txt'), 'DS-LONE\n');
    const c = shots(root, ['compare', '--elements', path.join(root, 'lone.txt'), '--out', path.join(root, 'o'), '--renderer', SPOT]);
    eq(`UI-RN-3 ${label} is a usage error for compare (exit)`, 2, c.status);
    check(`UI-RN-3 ${label}: the one message names the key`, c.stderr.trim().split('\n').length === 1 && c.stderr.includes(`key "${key}"`), c.stderr);
    eq(`UI-RN-3 ${label} is a usage error for select (exit)`, 2, shots(root, ['select', '--full']).status);
  }
  const lim = compareProject();
  conf(lim, { channelTolerance: 255, pixelTolerance: 1 });
  check('UI-RN-3 the limits 255 and 1 are valid', shots(lim, ['select', '--full']).status === 0);
}

{
  // UI-RN-19, UI-RN-20: the story image is compared under the same tolerance (MISMATCH has no delta suffix)
  const SPOT = path.join(__dirname, 'spot-renderer.cjs');
  const look = (root, storyHover) => {
    for (const s of ['default', 'hover']) put(root, `src/ui/base/controls/btn/design/samples/${s}.sample.tsx`, `export default () => <View testID="DS-BTN@1" data-fake="10,20,30" />;\n`);
    put(root, 'storybook-static/btn--default.story.json', { ds: 'DS-BTN', state: 'default', color: '10,20,30' });
    put(root, 'storybook-static/btn--other.story.json', { ds: null, state: null, color: '10,20,30' });
    put(root, 'storybook-static/btn--hover.story.json', Object.assign({ ds: 'DS-BTN', state: 'hover', color: '10,20,30' }, storyHover));
  };
  const run2 = (root) => {
    fs.writeFileSync(path.join(root, 'btn.txt'), 'DS-BTN\n');
    const r = shots(root, ['compare', '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'result'), '--renderer', SPOT]);
    return `${r.status} ${out(r)}`;
  };
  const storyVerdict = (storyHover, config) => {
    const root = compareProject();
    if (config !== undefined) put(root, '.claude/ui-react-native.json', Object.assign({ viewport: '640x480' }, config));
    look(root, {});
    run2(root);
    adoptBaselines(root);
    fs.rmSync(path.join(root, 'result'), { recursive: true });
    look(root, storyHover);
    return run2(root);
  };
  eq('UI-RN-20 the same story image is equal to the baseline', '0 ui-rn-screenshots: OK (4 images)', storyVerdict({}));
  eq('UI-RN-19 a story one pixel 8 levels off the baseline equals it by default', '0 ui-rn-screenshots: OK (4 images)', storyVerdict({ spots: '1:8' }));
  eq('UI-RN-19 UI-RN-20 a story one pixel 9 levels off is a MISMATCH without delta or count', '1 MISMATCH src/btn/btn.tsx DS-BTN hover', storyVerdict({ spots: '1:9' }));
  eq('UI-RN-19 UI-RN-20 a story with 11 of 10000 pixels one level off is a MISMATCH', '1 MISMATCH src/btn/btn.tsx DS-BTN hover', storyVerdict({ spots: '11:1' }));
  eq('UI-RN-19 UI-RN-3 a story one pixel one level off is a MISMATCH with both keys 0', '1 MISMATCH src/btn/btn.tsx DS-BTN hover', storyVerdict({ spots: '1:1' }, { channelTolerance: 0, pixelTolerance: 0 }));
  eq('UI-RN-19 a story of another size is a MISMATCH even at the widest tolerance', '1 MISMATCH src/btn/btn.tsx DS-BTN hover', storyVerdict({ size: '101x100' }, { channelTolerance: 255, pixelTolerance: 1 }));
}

{
  // UI-RN-20 DEBT-MISMATCH: a component declaring an older version of the element (DS-BTN@2, current 4) whose story differs from the
  // baseline is a non-failing DEBT-MISMATCH on a merge request run and an ordinary MISMATCH with --release
  const root = compareProject();
  compare(root);
  adoptBaselines(root);
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  put(root, 'src/ui/base/controls/btn/design/btn.json', Object.assign({}, JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8')), { version: 4 }));
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@2\nexport const Btn = 1;\n');
  fx.storybook(root, { 'btn--default': { color: '9,9,9' } });
  const mr = compare(root);
  eq('UI-WEB-53 a MISMATCH of a component declaring an older version is a DEBT-MISMATCH line and the OK line, exit 0', 'DEBT-MISMATCH src/btn/btn.tsx DS-BTN@2 default, current version is 4\nui-rn-screenshots: OK (7 images)', out(mr));
  eq('UI-WEB-53 the DEBT-MISMATCH run exits 0', 0, mr.status);
  const rel = compare(root, ['--release']);
  eq('UI-WEB-53 UI-RN-26 with --release the same mismatch is a failing MISMATCH', 'MISMATCH src/btn/btn.tsx DS-BTN default', out(rel));
  eq('UI-WEB-53 UI-RN-26 with --release the run exits 1', 1, rel.status);
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@4\nexport const Btn = 1;\n');
  for (const args of [[], ['--release']]) {
    const cur = compare(root, args);
    eq(`UI-WEB-53 a component declaring the current version has no tolerance (${args.join('') || 'merge request run'})`, 'MISMATCH src/btn/btn.tsx DS-BTN default', out(cur));
    eq(`UI-WEB-53 the current-version mismatch exits 1 (${args.join('') || 'merge request run'})`, 1, cur.status);
  }
  eq('UI-WEB-53 --release belongs to compare: select refuses it', 2, shots(root, ['select', '--full', '--release']).status);
}

{
  // UI-WEB-61 DEBT-MISSING-STORY: a component declaring an older version of the element (DS-BTN@1, current 2) with no story for a state
  // is a non-failing DEBT-MISSING-STORY on a merge request run and an ordinary MISSING-STORY with --release
  const root = compareProject({ 'btn--hover': null });
  compare(root);
  adoptBaselines(root);
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  put(root, 'src/ui/base/controls/btn/design/btn.json', Object.assign({}, JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8')), { version: 2 }));
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@1\nexport const Btn = 1;\n');
  const mr = compare(root);
  const mrLines = out(mr).split('\n');
  eq('UI-WEB-61 UI-WEB-62 a missing story of a component declaring an older version is exactly one DEBT-MISSING-STORY line', 'DEBT-MISSING-STORY src/btn/btn.tsx DS-BTN@1 hover, current version is 2', mrLines.filter((l) => l.startsWith('DEBT-MISSING-STORY')).join('\n'));
  eq('UI-WEB-61 the debt line is followed by the OK line and the run exits 0', true, mrLines.length === 2 && /^ui-rn-screenshots: OK \(\d+ images\)$/.test(mrLines[1]) && mr.status === 0);
  const rel = compare(root, ['--release']);
  eq('UI-WEB-61 UI-RN-26 with --release the same finding is a failing MISSING-STORY', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', out(rel));
  eq('UI-WEB-61 UI-RN-26 with --release the run exits 1', 1, rel.status);
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@2\nexport const Btn = 1;\n');
  for (const args of [[], ['--release']]) {
    const cur = compare(root, args);
    eq(`UI-WEB-63 a missing story of a component at the current version is a failing MISSING-STORY (${args.join('') || 'merge request run'})`, 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', out(cur));
    eq(`UI-WEB-63 the current-version missing story exits 1 (${args.join('') || 'merge request run'})`, 1, cur.status);
  }
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@3\nexport const Btn = 1;\n');
  eq('UI-WEB-63 a declaration DEBT does not cover (NEWER) keeps the missing story failing', 1, compare(root).status);
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@1\nexport const Btn = 1;\n');
  fx.storybook(root, { 'btn--hover': null, 'card--default': { color: null } });
  const noRoot = compare(root);
  eq('UI-WEB-63 NO-ROOT stays failing next to a debt line', true, out(noRoot).includes('NO-ROOT src/card/card.stories.tsx DS-CARD default') && noRoot.status === 1);
}

{
  // UI-RN-77: a sample is a story of the build; one that does not open is a STORY-FAILED line of its file, and ends its state
  const root = compareProject({ 'btn--hover': null });
  const sample = 'src/ui/base/controls/btn/design/samples/hover.sample.tsx';
  const index = JSON.parse(fs.readFileSync(path.join(root, 'storybook-static/index.json'), 'utf8'));
  index.entries['sample--btn-hover'] = { type: 'story', id: 'sample--btn-hover', name: sample, title: 'samples', importPath: './.ui-rn-samples/samples.stories.tsx' };
  put(root, 'storybook-static/index.json', index);
  const hang = (n) => put(root, sample, `export default () => <View testID="DS-BTN@1" data-fake="200,0,0" data-hang="${n}" />;\n`);
  const late = (n, workers) => { hang(n); fs.rmSync(path.join(root, 'result'), { recursive: true, force: true }); return compare(root, [], { UI_RENDER_WORKERS: String(workers) }); };
  const once = late(1, 1);
  eq('UI-RN-77 a sample that opens at the second attempt is judged as any other', true, out(once).includes('MISSING-BASELINE DS-BTN hover') && !out(once).includes('STORY-FAILED'));
  eq('UI-RN-77 UI-WEB-688 and takes one line with the name of the command', 'ui-rn-screenshots: story sample--btn-hover opened at the second attempt', once.stderr.trim());
  const one = late(-1, 1);
  eq('UI-RN-20 UI-RN-77 UI-WEB-686 a sample that never opens names its file and its story, and nothing of the state is judged', true,
    out(one).split('\n').includes(`STORY-FAILED ${sample} sample--btn-hover open`) && !/(MISSING-STORY|MISSING-BASELINE|NO-ROOT)[^\n]*(hover)/.test(out(one)));
  eq('UI-RN-77 the other states are compared', true, out(one).includes('MISSING-BASELINE DS-BTN default') && out(one).includes('MISSING-BASELINE DS-CARD default'));
  eq('UI-RN-77 no stack trace', '', one.stderr.trim());
  const four = late(-1, 4);
  eq('UI-LAY-9 UI-RN-77 with 4 workers the findings are those of 1', `${one.status}|${out(one)}`, `${four.status}|${out(four)}`);
}

finish('select picks the elements of the affected components and of the changed element files (styles.ts, sample.tsx, config, baselines) and skips on an empty set, refuses a config that would screenshot too little, compare finds MISSING-BASELINE / STALE-BASELINE / MISMATCH / MISSING-STORY / NO-ROOT in byte order over the react-native-web set only and never writes into the baselines directory, the only renderer seam is the flag, and the sample stories are generated from the palette');
