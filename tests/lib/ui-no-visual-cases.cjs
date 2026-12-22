// tests/lib/ui-no-visual-cases.cjs — the cases of tests/ui-no-visual.test.sh: a state with `noVisual: true` in every reader of the states
// (facts UI-PAL-34..39, UI-LNK-33, UI-LNK-34, UI-WEB-567..571, UI-WA-67, UI-WA-68). Node core only; no browser.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const REPO = fx.repo;
const { stackDir } = require('./ui-layers.cjs');
// The tools run from a copy that holds only the layers used: the source tree also has `react`, which claims `.tsx` as well.
const tool = (layer, name) => path.join(stackDir(), layer, 'tooling', name);
const entities = require(tool('ui', 'ui-entities.cjs'));
const linkage = require(tool('ui', 'ui-linkage.cjs'));
const guard = require(path.join(REPO, 'tooling', 'mcp-gitlab', 'tools', 'lib', 'ui-stale-guard.cjs'));
const rnSamples = require(tool('ui-react-native', 'ui-rn-samples.cjs'));
const gate = require(tool('ui-web', 'ui-web-a11y.cjs'));
const FAKE = path.join(__dirname, 'fake-renderer.cjs');

const BTN = fx.entityDir('btn');
const PASSPORT = `${BTN}/design/btn.json`;
const sample = (name) => ({ name, sample: `${BTN}/design/samples/${name}.html` });
const HIDDEN = { name: 'hidden', noVisual: true };

// The fixture with the state `hidden` of DS-BTN, which renders nothing.
function project(states, extra) {
  const root = fx.project();
  const spec = JSON.parse(fs.readFileSync(path.join(root, PASSPORT), 'utf8'));
  put(root, PASSPORT, Object.assign(spec, { states: states || [sample('default'), sample('hover'), HIDDEN] }, extra || {}));
  return root;
}
const malformed = (root) => linkage.readPalette(root).malformed.map((m) => `${m.path}: ${m.reason}`);
const script = (layer, name, root, args) => run(tool(layer, name), ['--root', root].concat(args));
const lines = (r) => r.stdout.trim();

(async () => {
  // ---- UI-PAL-34..36: the palette reader -----------------------------------------------------------------------------------
  {
    const root = project();
    eq('UI-PAL-34 a state with noVisual true and no sample is a state of the element', '', malformed(root).join('\n'));
    const el = linkage.readPalette(root).elements.get('DS-BTN');
    eq('UI-PAL-34 the resolved state carries the key and no sample', JSON.stringify(HIDDEN), JSON.stringify(el.states[2]));
    eq('UI-PAL-34 a state without the key keeps its shape', JSON.stringify(sample('default')), JSON.stringify(el.states[0]));
  }
  const refused = [
    ['false', [sample('default'), { name: 'hidden', noVisual: false }], {}, /"hidden": "noVisual" must be the boolean true/],
    ['a string', [sample('default'), { name: 'hidden', noVisual: 'true' }], {}, /"hidden": "noVisual" must be the boolean true/],
    ['beside a sample', [sample('default'), Object.assign({ noVisual: true }, sample('hover'))], {}, /"hover" has both "noVisual" and "sample"/],
    ['on the base state', [sample('default'), HIDDEN], { base: 'hidden' }, /"base" names the state "hidden", which carries "noVisual"/],
    ['on every state', [HIDDEN], {}, /"noVisual" is on every state/],
  ];
  const exists = async (rel) => true; // eslint-disable-line no-unused-vars -- every pointer of these specs names a file
  for (const [label, states, extra, reason] of refused) {
    const root = project(states, extra);
    const found = malformed(root);
    check(`UI-PAL-35 noVisual ${label} is a MALFORMED spec`, found.length >= 1 && found[0].startsWith(PASSPORT) && reason.test(found[0]), found.join('\n'));
    check(`UI-PAL-35 noVisual ${label}: the element has no resolved contract`, !linkage.readPalette(root).elements.has('DS-BTN'));
    const r = await guard.validatePassport(exists, 'base', fs.readFileSync(path.join(root, PASSPORT), 'utf8'), PASSPORT);
    check(`UI-PAL-35 the server's guard refuses noVisual ${label} too`, typeof r.reason === 'string' && /noVisual/.test(r.reason), JSON.stringify(r));
  }
  {
    const root = project();
    const r = await guard.validatePassport(exists, 'base', fs.readFileSync(path.join(root, PASSPORT), 'utf8'), PASSPORT);
    eq('UI-PAL-34 the server reads a spec with a state with no visual', 'DS-BTN', r.element && r.element.id);
  }
  {
    // UI-PAL-14: `default` with no visual is not the base state by the fallback, and is no MALFORMED spec.
    const root = project([{ name: 'default', noVisual: true }, sample('hover')]);
    eq('UI-PAL-14 a default with no visual is not the base state', null, linkage.readPalette(root).elements.get('DS-BTN').base);
  }
  // A derived element: inherits, replaces, takes the visual away and drops.
  const derived = (root, states, extra) => {
    const dir = fx.entityDir('derived');
    put(root, `${dir}/design/derived.css`, '.derived { }\n');
    put(root, `${dir}/design/derived.json`, Object.assign({ level: 'base', id: 'DS-DERIVED', version: 1, extends: 'DS-BTN@1', sizes: [], variants: [], states, events: [], textSlots: [], styles: [`${dir}/design/derived.css`] }, extra || {}));
  };
  const statesOfDerived = (root) => (linkage.readPalette(root).elements.get('DS-DERIVED') || { states: [] }).states.map((s) => (s.noVisual ? `${s.name}!` : s.name)).join(' ');
  {
    const root = project();
    derived(root, []);
    eq('UI-PAL-36 a derived element inherits a state with its noVisual', 'default hover hidden!', statesOfDerived(root));
    derived(root, [{ name: 'hover', noVisual: true }]);
    eq('UI-PAL-36 an own entry with noVisual takes the visual from an inherited state', 'default hover! hidden!', statesOfDerived(root));
    derived(root, [sample('hover'), { name: 'hidden', sample: `${BTN}/design/samples/default.html` }]);
    eq('UI-PAL-36 an own entry with a sample gives the state a visual', 'default hover hidden', statesOfDerived(root));
    derived(root, [], { dropStates: ['hidden'] });
    eq('UI-PAL-36 a state with noVisual can be dropped', 'default hover', statesOfDerived(root));
    derived(root, [{ name: 'default', noVisual: true }, { name: 'hover', noVisual: true }]);
    check('UI-PAL-35 every resolved state with no visual is MALFORMED', /DS-|derived\.json: "noVisual" is on every state/.test(malformed(root).join('\n')) && statesOfDerived(root) === '', malformed(root).join('\n'));
    derived(root, [{ name: 'hover', noVisual: true }], { base: 'hover' });
    check('UI-PAL-35 an own base on a resolved state with no visual is MALFORMED', /derived\.json: "base" names the state "hover"/.test(malformed(root).join('\n')), malformed(root).join('\n'));
  }
  {
    const root = project([sample('default'), sample('hover'), HIDDEN], { base: 'hover' });
    derived(root, [{ name: 'hover', noVisual: true }]);
    check('UI-PAL-35 an inherited base on a state with no visual is MALFORMED', /derived\.json: "base" names the state "hover"/.test(malformed(root).join('\n')), malformed(root).join('\n'));
  }
  {
    // UI-PAL-34: a screen passport ignores the key and each of its states names a sample.
    const root = project();
    const dir = 'src/features/shop/screens/list';
    put(root, `${dir}/design/samples/default.html`, '<p>x</p>\n');
    const screen = (states) => put(root, `${dir}/design/list.json`, { level: 'screen', route: '/list', layout: 'main', builtFrom: ['DS-BTN'], states });
    screen([{ name: 'default', sample: `${dir}/design/samples/default.html`, noVisual: true }]);
    const entry = entities.discover(root).entries.find((e) => e.path === dir);
    eq('UI-PAL-34 a screen ignores the key', JSON.stringify([{ name: 'default', sample: `${dir}/design/samples/default.html` }]), JSON.stringify(entry && entry.states));
    screen([{ name: 'default', noVisual: true }]);
    check('UI-PAL-34 a screen state without a sample stays MALFORMED', /needs a "sample" pointer/.test(entities.discover(root).problems.map((p) => p.reason).join('\n')), JSON.stringify(entities.discover(root).problems));
  }

  // ---- UI-LNK-33, UI-LNK-34, UI-PAL-37: linkage ----------------------------------------------------------------------------
  {
    const root = project();
    eq('UI-PAL-37 the check passes a state with no visual that has no file', 0, script('ui', 'ui-linkage.cjs', root, ['check']).status);
    const map = JSON.parse(script('ui', 'ui-linkage.cjs', root, ['map']).stdout);
    eq('UI-PAL-37 UI-LNK-32 the map writes the state as the spec writes it', JSON.stringify(HIDDEN), JSON.stringify(map.elements['DS-BTN'].states[2]));
    put(root, `${BTN}/design/samples/hidden.html`, '<p>left</p>\n');
    put(root, `${BTN}/design/samples/hidden.sample.tsx`, 'left\n');
    put(root, `${BTN}/design/samples/hidden-too.html`, 'another state name\n');
    put(root, `${BTN}/design/baselines/hidden.png`, 'left');
    const r = script('ui', 'ui-linkage.cjs', root, ['check']);
    eq('UI-LNK-33 UI-LNK-34 the files left for the state are findings in byte order', [
      `NO-VISUAL-BASELINE ${BTN}/design/baselines/hidden.png DS-BTN hidden`,
      `NO-VISUAL-SAMPLE ${BTN}/design/samples/hidden.html DS-BTN hidden`,
      `NO-VISUAL-SAMPLE ${BTN}/design/samples/hidden.sample.tsx DS-BTN hidden`,
    ].join('\n'), lines(r));
    eq('UI-LNK-33 they fail the check', 1, r.status);
    eq('UI-LNK-33 map ignores them', 0, script('ui', 'ui-linkage.cjs', root, ['map']).status);
    derived(root, []);
    eq('UI-LNK-33 a derived element is judged on its own folder: the base files are no finding of it', 3, lines(script('ui', 'ui-linkage.cjs', root, ['check'])).split('\n').length);
  }

  // ---- UI-PAL-37: the React Native sample generator, class ownership, the embed command ---------------------------------------
  {
    const root = project();
    const samples = rnSamples.samplesOf(root);
    eq('UI-PAL-37 no sample of a state with no visual is generated a story', 0, samples.filter((s) => s === undefined || s.includes('hidden')).length);
    check('UI-PAL-37 the other samples are listed', samples.includes(sample('hover').sample), samples.join(' '));
    const own = script('ui-web', 'ui-web-class-ownership.cjs', root, []);
    eq('UI-PAL-37 the class-ownership check reads no sample for it', script('ui-web', 'ui-web-class-ownership.cjs', fx.project(), []).stdout, own.stdout);
    const embed = script('ui-web', 'ui-web-embed.cjs', root, ['check']);
    eq('UI-WEB-569 its presence in a spec fails no run', `0|`, `${embed.status}|${embed.stderr}`);
    put(root, `${fx.entityDir('card')}/design/samples/default.html`, '<div data-ds="DS-CARD@1"><div data-ds="DS-BTN@1" data-ds-state="hidden"></div></div>\n');
    const before = fs.readFileSync(path.join(root, fx.entityDir('card'), 'design', 'samples', 'default.html'), 'utf8');
    const named = script('ui-web', 'ui-web-embed.cjs', root, ['check']);
    check('UI-WEB-569 an instance naming the state is refused as one with a missing sample',
      named.status === 1 && /EMBED-SOURCE-UNPARSABLE \S+default\.html:1 DS-BTN hidden - sample missing/.test(named.stdout), `${named.stdout}${named.stderr}`);
    script('ui-web', 'ui-web-embed.cjs', root, ['refresh']);
    eq('UI-WEB-569 the instance is left untouched', before, fs.readFileSync(path.join(root, fx.entityDir('card'), 'design', 'samples', 'default.html'), 'utf8'));
    const converted = script('ui-web', 'ui-web-embed.cjs', root, ['convert', '--dry-run']);
    check('UI-WEB-569 convert runs over a spec with the state', converted.status !== 2 && converted.stderr === '', `${converted.status} ${converted.stderr}`);
  }

  // ---- UI-EST-32: the estimate ---------------------------------------------------------------------------------------------
  {
    const root = project([sample('default'), HIDDEN]);
    put(root, 'mock/index.html', '<div data-ds="DS-NEW"></div>\n');
    put(root, 'mock/DS-NEW.json', { level: 'base', id: 'DS-NEW', version: 1, sizes: [], variants: [], states: [sample('default'), HIDDEN], events: [], textSlots: [], styles: [`${BTN}/design/btn.css`] });
    const r = script('ui', 'ui-estimate.cjs', root, ['mock']);
    check('UI-EST-32 UI-PAL-37 the feature set holds the state with no visual, so the draft is equal to the element', r.stdout.includes('SIMILAR DS-NEW DS-BTN 1.00'), `${r.stdout}${r.stderr}`);
  }

  // ---- UI-PAL-31, UI-PAL-34: one state may carry both keys -------------------------------------------------------------------
  {
    const both = Object.assign({ emulatesFocus: true }, HIDDEN);
    const root = project([sample('default'), sample('hover'), both]);
    eq('UI-PAL-31 UI-PAL-34 a state with noVisual and emulatesFocus is a state of the element', '', malformed(root).join('\n'));
    const state = linkage.readPalette(root).elements.get('DS-BTN').states.find((s) => s.name === 'hidden');
    eq('UI-PAL-31 UI-PAL-34 the readers carry both keys and no sample', JSON.stringify({ name: 'hidden', noVisual: true, emulatesFocus: true }), JSON.stringify(state));
    const passport = async (states) => {
      const spec = JSON.parse(fs.readFileSync(path.join(root, PASSPORT), 'utf8'));
      const r = await guard.validatePassport(async () => true, 'base', JSON.stringify(Object.assign(spec, { states })), PASSPORT);
      return r.reason || '';
    };
    eq('UI-PAL-31 UI-PAL-34 the tracker guard accepts the passport too', '', await passport([sample('default'), both]));
    check('UI-PAL-32 a wrong emulatesFocus beside noVisual is still refused by it', /emulatesFocus/.test(await passport([sample('default'), Object.assign({}, HIDDEN, { emulatesFocus: false })])));
    const bad = project([sample('default'), Object.assign({}, HIDDEN, { emulatesFocus: false })]);
    check('UI-PAL-32 and by the palette reader', /emulatesFocus/.test(malformed(bad).join('\n')), malformed(bad).join('\n'));
  }

  // ---- UI-PAL-32, UI-PAL-33: the server judges the states with a visual, and only in a spec without `extends` --------------------
  {
    const root = project();
    const on = (name) => Object.assign({ emulatesFocus: true }, sample(name));
    const verdict = async (states, extra) => {
      const spec = JSON.parse(fs.readFileSync(path.join(root, PASSPORT), 'utf8'));
      const r = await guard.validatePassport(async () => true, 'base', JSON.stringify(Object.assign(spec, { states }, extra || {})), PASSPORT);
      return r.reason || '';
    };
    const all = await verdict([on('default'), on('hover'), HIDDEN]);
    check('UI-PAL-32 the server: every state with a visual carries the key, one state has none: malformed', /stands on every state with a visual/.test(all), all);
    eq('UI-PAL-32 the server: one state with a visual lacks the key: accepted', '', await verdict([sample('default'), on('hover'), HIDDEN]));
    const none = await verdict([Object.assign({ emulatesFocus: true }, HIDDEN)]);
    check('UI-PAL-32 the server: no state with a visual is not judged by this rule', /"noVisual" is on every state/.test(none) && !/emulatesFocus/.test(none), none);
    eq('UI-PAL-33 the server does not judge the own states of a spec with extends', '', await verdict([on('hover'), HIDDEN], { extends: 'DS-BASE@1' }));
  }

  // ---- UI-WEB-567..571: the screenshot comparison --------------------------------------------------------------------------
  const compare = (root, args, env) => {
    put(root, 'elements.txt', 'DS-BTN\n');
    return run(tool('ui-web', 'ui-web-screenshots.cjs'), ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'result'), '--renderer', FAKE].concat(args || []), { env: Object.assign({}, process.env, env || {}) });
  };
  const adopted = (root, stories) => {
    fx.storybook(root, stories);
    compare(root);
    fx.adopt(root, path.join(root, 'result'));
  };
  {
    const root = project();
    adopted(root);
    const r = compare(root);
    eq('UI-WEB-567 a state with no visual renders nothing, needs no story or baseline and is counted nowhere', 'ui-web-screenshots: OK (4 images)', lines(r));
    eq('UI-WEB-567 the release run agrees', 'ui-web-screenshots: OK (4 images)', lines(compare(root, ['--release'])));
    fx.storybook(root, { 'btn--hover': null });
    eq('UI-WEB-567 a visible state with no story is still MISSING-STORY', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', lines(compare(root)));
  }
  {
    const root = project();
    adopted(root);
    // A snapshot of ragged end slots, which the geometry rules report on any other story.
    const row = (left) => ({ id: 'DS-ROW@1', parent: 0, end: { left, right: left + 80 } });
    const geometry = { instances: [row(120), row(168.5), row(120)] };
    fx.storybook(root, { 'btn--default': { geometry } });
    const ragged = lines(compare(root));
    check('UI-WEB-568 the snapshot of the next case is one GEOMETRY line on a visible state', /^GEOMETRY row-end-slot [^\n]* DS-BTN default [^\n]*$/.test(ragged), ragged);
    fx.storybook(root, {
      'btn--hidden': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'hidden', color: null, geometry },
      'btn--set': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'hover,hidden', color: '9,9,9', geometry },
    });
    const line = 'NO-VISUAL-STORY src/btn/btn.stories.tsx DS-BTN hidden';
    for (const args of [[], ['--release']]) {
      const r = compare(root, args);
      eq(`UI-WEB-568 a story naming the state, alone or in a set, is the one finding about it ${args.join(' ')}`, line, lines(r));
      eq(`UI-WEB-568 it fails the run ${args.join(' ')}`, 1, r.status);
    }
    check('UI-WEB-269 no combination that holds it is composed', !fs.existsSync(path.join(root, 'result', 'DS-BTN', 'hover,hidden.png')));
  }
  {
    // UI-WEB-570: a sample and a story whose root cannot be captured.
    const root = project();
    adopted(root);
    fx.storybook(root, { 'btn--default': { color: 'zero' } });
    const story = compare(root);
    eq('UI-WEB-570 a story with a zero-size root is a named finding and the run goes on', 'ZERO-SIZE-ROOT src/btn/btn.stories.tsx DS-BTN default', lines(story));
    eq('UI-WEB-570 it exits 1', 1, story.status);
    fx.storybook(root);
    put(root, sample('hover').sample, '<div data-ds="DS-BTN@1" data-fake="zero">h</div>\n');
    const r = compare(root);
    eq('UI-WEB-570 a sample with a zero-size root ends the state: its story is not compared', `ZERO-SIZE-ROOT ${sample('hover').sample} DS-BTN hover`, lines(r));
    eq('UI-WEB-570 it exits 1', 1, r.status);
    eq('UI-WEB-570 it is never a debt line under --release either', 1, compare(root, ['--release']).status);
  }

  // ---- UI-WEB-567, UI-WEB-568, UI-WEB-570: the React Native layer ------------------------------------------------------------
  {
    const rnfx = require('./ui-rn-fixture.cjs');
    const root = rnfx.project({ layer: false });
    const spec = JSON.parse(fs.readFileSync(path.join(root, PASSPORT), 'utf8'));
    put(root, PASSPORT, Object.assign(spec, { states: spec.states.concat(HIDDEN) }));
    const rn = () => {
      put(root, 'elements.txt', 'DS-BTN\n');
      return run(tool('ui-react-native', 'ui-rn-screenshots.cjs'), ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'result'), '--renderer', path.join(__dirname, 'fake-rn-renderer.cjs')]);
    };
    rnfx.storybook(root);
    rn();
    rnfx.adopt(root, path.join(root, 'result'));
    eq('UI-WEB-567 the React Native comparison expects nothing for the state', 'ui-rn-screenshots: OK (4 images)', lines(rn()));
    rnfx.storybook(root, { 'btn--hidden': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'hidden', color: 'zero' } });
    eq('UI-WEB-568 a React Native story naming it is NO-VISUAL-STORY, in place of ZERO-SIZE-ROOT', 'NO-VISUAL-STORY src/btn/btn.stories.tsx DS-BTN hidden', lines(rn()));
    rnfx.storybook(root, { 'btn--default': { color: 'zero' } });
    eq('UI-WEB-570 a React Native story with a zero-size root is the finding', 'ZERO-SIZE-ROOT src/btn/btn.stories.tsx DS-BTN default', lines(rn()));
  }

  // ---- UI-WA-67, UI-WA-68: the accessibility gate ---------------------------------------------------------------------------
  {
    const root = project();
    const ok = { violations: [], raw: {}, keyboard: { unreachable: [], notVisible: [], trap: null, cutOff: null } };
    const scan = async (stories) => {
      fx.storybook(root, stories);
      put(root, 'elements.txt', 'DS-BTN\n');
      const opened = [];
      const driver = async () => {
        let current = null;
        return {
          async openStory(id) { current = id; opened.push(id); const d = JSON.parse(fs.readFileSync(path.join(root, 'storybook-static', `${id}.story.json`), 'utf8')); return { ds: d.ds, state: d.state }; },
          async checkStory() { opened.push(`check ${current}`); return ok; },
          takeBlocked() { return []; },
          async close() {},
        };
      };
      const out = await gate.runScan({ root, elements: path.join(root, 'elements.txt'), out: path.join(root, 'out'), storybook: 'storybook-static', release: false }, driver);
      return { out, opened };
    };
    const clean = await scan();
    eq('UI-WA-67 no MISSING-STORY for a state with no visual', '|2', `${clean.out.lines.join('\n')}|${clean.out.count}`);
    const named = await scan({
      'btn--hidden': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'hidden', color: null },
      'btn--set': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'hover,hidden', color: null },
    });
    eq('UI-WA-67 a story naming it is NO-VISUAL-STORY', 'NO-VISUAL-STORY src/btn/btn.stories.tsx DS-BTN hidden', named.out.lines.join('\n'));
    eq('UI-WA-67 such a story is neither scanned nor counted', '2|', `${named.out.count}|${named.opened.filter((l) => /check btn--(hidden|set)/.test(l)).join(' ')}`);
    const zero = await scan({ 'btn--default': { color: 'zero' } });
    eq('UI-WA-68 a story with a zero-size root is scanned as any other, with no finding of its own', '|2', `${zero.out.lines.join('\n')}|${zero.out.count}`);
  }

  // ---- UI-PAL-38: the board ------------------------------------------------------------------------------------------------
  {
    const root = project([HIDDEN, sample('default')]);
    const r = script('ui', 'ui-board.cjs', root, ['build', '--out', path.join(root, 'ui-board')]);
    eq('UI-PAL-38 the board builds without --storybook', '0|', `${r.status}|${r.stderr}`);
    const page = fs.readFileSync(path.join(root, 'ui-board', 'entities', ...`${BTN}.html`.split('/')), 'utf8');
    check('UI-PAL-38 the state has its button, in the passport order', />hidden<\/button>\s*<button[^>]*>default</.test(page), page);
    const panel = page.split('<div data-state-panel')[1];
    check('UI-PAL-38 its place shows only the line "no visual"', /^>\s*<p class="note">no visual<\/p>\s*<\/div>/.test(panel.replace(/^[^>]*/, '')), panel.slice(0, 300));
    check('UI-PAL-38 no "sample missing" is shown for it', !page.includes('sample missing'));
  }

  // ---- UI-ROOT-5, UI-ROOT-19: the same verdicts with the application in `appRoot` ---------------------------------------------
  {
    const flat = project();
    adopted(flat);
    const top = tmp('ui-no-visual-app-root');
    fs.cpSync(flat, path.join(top, 'app'), { recursive: true });
    fs.renameSync(path.join(top, 'app', '.claude'), path.join(top, '.claude'));
    put(top, '.claude/project-layout.json', { appRoot: 'app' });
    const at = (name) => path.join(top, 'app', ...name.split('/'));
    const shoot = () => {
      put(top, 'elements.txt', 'DS-BTN\n');
      return run(tool('ui-web', 'ui-web-screenshots.cjs'), ['--root', top, 'compare', '--elements', path.join(top, 'elements.txt'), '--out', path.join(top, 'result'), '--storybook', at('storybook-static'), '--renderer', FAKE]);
    };
    const clean = shoot();
    eq('UI-WEB-567 UI-ROOT-5 the application in app/: nothing is expected for the state', 'ui-web-screenshots: OK (4 images)', `${lines(clean)}${clean.stderr}`);
    fx.storybook(path.join(top, 'app'), { 'btn--hidden': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'hidden', color: null } });
    eq('UI-WEB-568 UI-ROOT-19 a story naming it is NO-VISUAL-STORY', 'NO-VISUAL-STORY src/btn/btn.stories.tsx DS-BTN hidden', lines(shoot()));
    put(top, `app/${BTN}/design/samples/hidden.html`, '<div data-ds="DS-BTN@1"></div>\n');
    const linked = script('ui', 'ui-linkage.cjs', top, ['check']);
    check('UI-LNK-33 UI-ROOT-19 a leftover sample is found, named from the application root as every UI line is', linked.stdout.split('\n').includes(`NO-VISUAL-SAMPLE ${BTN}/design/samples/hidden.html DS-BTN hidden`), `${linked.stdout}${linked.stderr}`);
    fs.rmSync(at(`${BTN}/design/samples/hidden.html`));
    const built = script('ui', 'ui-board.cjs', top, ['build', '--out', path.join(top, 'ui-board')]);
    eq('UI-PAL-38 UI-ROOT-19 the board is built', '0|', `${built.status}|${built.stderr}`);
    const found = fs.readdirSync(path.join(top, 'ui-board', 'entities'), { recursive: true }).map(String).filter((p) => p.replace(/\\/g, '/').endsWith(`${BTN}.html`));
    const page = found.length === 1 ? fs.readFileSync(path.join(top, 'ui-board', 'entities', found[0]), 'utf8') : '';
    check('UI-PAL-38 its place shows the line "no visual" and no "sample missing"', page.includes('<p class="note">no visual</p>') && !page.includes('sample missing'), found.join(' '));
  }

  // ---- UI-PAL-39: the texts of the layer -----------------------------------------------------------------------------------
  {
    const palette = fs.readFileSync(path.join(REPO, 'stack', 'ui', 'palette.md'), 'utf8');
    const bullet = palette.split('\n').find((l) => l.startsWith('* `noVisual`')) || '';
    for (const word of ['renders nothing', '`dropStates`', 'sample, story or baseline', 'NO-VISUAL-SAMPLE', 'NO-VISUAL-BASELINE', 'NO-VISUAL-STORY', 'MALFORMED', 'never a way to silence a finding', 'keeps its space']) {
      check(`UI-PAL-39 the palette reference says: ${word}`, bullet.includes(word), bullet);
    }
  }

  finish('a state with no visual in every reader of the states, the refused leftovers and malformed forms, and the zero-size root findings of the comparison');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
