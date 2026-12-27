// tests/lib/ui-web-screen-baselines-cases.cjs — the cases of tests/ui-web-screen-baselines.test.sh (Task #1266; facts UI-WEB-281 to UI-WEB-291, and
// the facts they edit: UI-BRD-29, UI-BRD-83, UI-WEB-3, UI-WEB-25, UI-WEB-29, UI-WEB-30, UI-WEB-31, UI-WEB-32, UI-WEB-39, UI-WEB-126, UI-WEB-127,
// UI-WEB-217, UI-AFF-27, UI-SCB-1, UI-SCB-2): the state stories of screens and layouts are compared, whole page, with the baselines
// `design/baselines/<state>@<width>.png` of their entity at the configured widths. `select` is run against throwaway git repositories and `compare`
// against the browser-free renderer of tests/lib/fake-renderer.cjs, whose story files give the colour of the page of a story per width. The real
// page shot is the browser case tests/lib/ui-web-screen-baselines-browser-cases.cjs. Entities are neutral. Node core only.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const fs = require('fs');
const path = require('path');
const { check, eq, put, run, tmp, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const SCRIPT = path.join(stackDir(), 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const FAKE = path.join(__dirname, 'fake-renderer.cjs');
const config = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-config.cjs'));
const SKIPPED = 'ui-web-screenshots: skipped (no affected element)';

const HOME = 'src/features/profile/screens/home';
const ABOUT = 'src/features/profile/screens/about';
const MAIN = 'src/app/layouts/main';
const SIDE = 'src/app/layouts/side';
const PANEL = 'src/ui/blocks/forms/panel';
const HOME_STORIES = `${HOME}/home.stories.tsx`;
const out = (r) => r.stdout.trim();
const lines = (r) => out(r).split('\n');
const take = (r, re) => lines(r).filter((l) => re.test(l));

const component = (selector, template) => `import { Component } from '@angular/core';\n@Component({ selector: '${selector}', template: '${template}' })\nexport class C {}\n`;
// The snapshot of a page with no block (UI-WEB-308), which the story and the sample of every screen here have, so that SAMPLE-DRIFT (UI-WEB-305) finds no difference.
const EMPTY_PAGE = { instances: [], drift: JSON.stringify({ blocks: [], scrollWidth: 0, clientWidth: 0 }) };
const state = (dir) => [{ name: 'default', sample: `${dir}/design/samples/default.html` }];

// The palette of the fixture (three base elements) plus a block that uses `app-btn`, a screen `home` that uses that block through the layout
// `main`, a screen `about` that uses `app-lone` directly and the layout `side`. `widths` is the `screenWidths` of the config (null: no key).
function project(widths) {
  const root = fx.project({ layer: false });
  put(root, '.claude/ui-web.json', widths === null ? { viewport: '640x480' } : { viewport: '640x480', screenWidths: widths });
  put(root, 'src/ui/base/controls/btn/btn.component.ts', component('app-btn', '<span></span>'));
  put(root, 'src/ui/base/controls/lone/lone.component.ts', component('app-lone', '<span></span>'));
  put(root, `${PANEL}/panel.component.ts`, component('app-panel', '<app-btn></app-btn>'));
  put(root, `${PANEL}/design/panel.css`, '.panel { }\n');
  put(root, `${PANEL}/design/samples/default.html`, '<div data-ds="DS-PANEL@1" data-fake="5,5,5">panel</div>\n');
  put(root, `${PANEL}/design/panel.json`, { level: 'block', id: 'DS-PANEL', version: 1, sizes: [], variants: [], states: state(PANEL), events: [], textSlots: [], styles: [`${PANEL}/design/panel.css`], builtFrom: ['DS-BTN'] });
  const screen = (dir, layout, tpl) => {
    put(root, `${dir}/design/samples/default.html`, `<p></p><!--drift ${JSON.stringify(EMPTY_PAGE)}-->`);
    put(root, `${dir}/${path.posix.basename(dir)}.component.ts`, component(`app-${path.posix.basename(dir)}`, tpl));
    put(root, `${dir}/design/${path.posix.basename(dir)}.json`, { level: 'screen', route: `/${path.posix.basename(dir)}`, layout, builtFrom: ['DS-BTN'], states: state(dir) });
  };
  screen(HOME, 'main', '<app-panel></app-panel>');
  screen(ABOUT, 'side', '<app-lone></app-lone>');
  for (const dir of [MAIN, SIDE]) {
    put(root, `${dir}/design/samples/default.html`, '<p></p>');
    put(root, `${dir}/${path.posix.basename(dir)}.component.ts`, component(`app-${path.posix.basename(dir)}`, '<router-outlet></router-outlet>'));
    put(root, `${dir}/design/${path.posix.basename(dir)}.json`, { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: state(dir) });
  }
  stories(root);
  return root;
}

// The stories of the screens and layouts, on top of those of the fixture. A screen story gives the colour of its page, and per width where
// `screenColors` says; the layout story and the story of `about` give a page of their own.
function stories(root, overrides) {
  const story = (entity, color, extra) => Object.assign({ importPath: `./${entity}/${path.posix.basename(entity)}.stories.tsx`, ds: null, screen: entity, state: 'default', color, geometry: EMPTY_PAGE }, extra);
  fx.storybook(root, Object.assign({
    'home--default': story(HOME, '10,20,30'),
    'about--default': story(ABOUT, '40,50,60'),
    'main--default': story(MAIN, '70,80,90'),
    'side--default': story(SIDE, '100,110,120'),
  }, overrides || {}));
}

function compare(root, listed, args, env) {
  fs.rmSync(path.join(root, 'result'), { recursive: true, force: true });
  put(root, 'elements.txt', '');
  put(root, 'screens.txt', listed.length === 0 ? '' : `${listed.join('\n')}\n`);
  return run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--screens', path.join(root, 'screens.txt'), '--out', path.join(root, 'result'), '--renderer', FAKE].concat(args || []), { env: Object.assign({}, process.env, env || {}) });
}
const ALL_SCREENS = [`layout ${MAIN}`, `layout ${SIDE}`, `screen ${ABOUT}`, `screen ${HOME}`];
const NAMES = [MAIN, SIDE, ABOUT, HOME];
// The Designer commits the proposed baselines of a run: every `<path>/<state>@<width>.png` of the result goes to the entity folder.
function adoptScreens(root) {
  for (const entity of NAMES) {
    const from = path.join(root, 'result', ...entity.split('/'));
    if (fs.existsSync(from)) fx.copyDir(from, path.join(root, ...entity.split('/'), 'design', 'baselines'));
  }
}
const cleanOk = (n) => `ui-web-screenshots: OK (${n} images)`;

// ---- UI-WEB-281, UI-WEB-3, UI-WEB-291, UI-WEB-217: the key `screenWidths` ---------------------------------------------------------------------
{
  const at = (value) => { const root = tmp('ui-web-widths'); put(root, '.claude/ui-web.json', value); return root; };
  eq('UI-WEB-281 the key is a list of positive integers, in the order written', '1280,390', config.loadConfig(at({ screenWidths: [1280, 390] }), { screenWidths: true }).screenWidths.join(','));
  eq('UI-WEB-281 the key has no default', undefined, config.loadConfig(at({ viewport: '640x480' }), { screenWidths: true }).screenWidths);
  eq('UI-WEB-281 the key is read by the screenshot job only: a loader that is not asked for it reads none', undefined, config.loadConfig(at({ screenWidths: [1280] })).screenWidths);
  for (const [label, value] of [['not a list', 1280], ['an empty list', []], ['a duplicate', [390, 390]], ['a zero', [0, 390]], ['a negative number', [-5]], ['a fraction', [390.5]], ['a string', ['390']], ['null', null]]) {
    const root = at({ screenWidths: value });
    stories(root);
    const r = compare(root, []);
    eq(`UI-WEB-281 UI-WEB-3 UI-WEB-291 ${label} is exit 2`, 2, r.status);
    check(`UI-WEB-281 ${label} names the file and the key screenWidths in one message`, /^ui-web-screenshots: config: key "screenWidths" in \.claude\/ui-web\.json /.test(r.stderr) && r.stderr.trim().split('\n').length === 1, r.stderr);
    eq(`UI-WEB-281 ${label} writes nothing`, false, fs.existsSync(path.join(root, 'result')));
    // UI-WEB-217: every other reader accepts the key and ignores its value
    check(`UI-WEB-217 the loader of the other jobs accepts ${label}`, config.loadConfig(root).screenWidths === undefined);
  }
  const sel = run(SCRIPT, ['--root', at({ screenWidths: [] }), 'select', '--full']);
  eq('UI-WEB-281 select reads the file with the same loader: a bad key is exit 2 there too', 2, sel.status);
  eq('UI-WEB-281 the height of the window is that of viewport: the key is the width only', 480, config.loadConfig(at({ viewport: '640x480', screenWidths: [390] }), { screenWidths: true }).viewport.height);
}
{
  // UI-WEB-291: the unreadable file, the unknown key, the wrong shape; UI-WEB-3: eight keys
  const at = (value) => { const root = tmp('ui-web-config'); put(root, '.claude/ui-web.json', value); return root; };
  const fails = (root) => { try { config.loadConfig(root); return null; } catch (e) { return e.message; } };
  check('UI-WEB-291 an unreadable file is an error that names the file', /unreadable/.test(fails(at('{ not json')) || ''));
  const unknown = fails(at({ bogus: 1 })) || '';
  check('UI-WEB-291 UI-WEB-3 a key outside the eight is an error naming the key, and the list of the known keys holds screenWidths', unknown.includes('"bogus"') && unknown.includes('screenWidths') && unknown.includes('boardWidths'), unknown);
  check('UI-WEB-291 the key embedCleanup is an error', /embedCleanup/.test(fails(at({ embedCleanup: true })) || ''));
  check('UI-WEB-291 a tolerance out of range is an error naming the key', /channelTolerance/.test(fails(at({ channelTolerance: 256 })) || ''));
  check('UI-WEB-291 a viewport of the wrong shape is an error naming the key', /viewport/.test(fails(at({ viewport: 'wide' })) || ''));
  eq('UI-WEB-3 the eight keys together are accepted', null, fails(at({ style: 'a/s', tokens: 'a/t', viewport: '10x10', screens: [], channelTolerance: 1, pixelTolerance: 0.5, boardWidths: [390], screenWidths: [390] })));
}

// ---- UI-WEB-286, UI-WEB-287, UI-WEB-288, UI-WEB-32, UI-WEB-31, UI-WEB-39, UI-AFF-27, UI-SCB-3: select -------------------------------------------
// `committed` are files of the base commit that a later commit deletes or renames (a baseline: a passport or a sample cannot go).
function repo(widths, committed) {
  const root = project(widths === undefined ? [1280, 390] : widths);
  for (const rel of committed || []) put(root, rel, 'old');
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'base');
  fx.git(root, 'checkout', '-q', '-b', 'feature');
  return root;
}
const select = (root) => run(SCRIPT, ['--root', root, 'select', '--target', 'main']);
function change(root, rel, text) { put(root, rel, text); fx.commitAll(root, `change ${rel}`); }
{
  const root = repo();
  eq('UI-WEB-32 UI-WEB-288 no change selects no element and no screen or layout: the single skipped line', SKIPPED, out(select(root)));
  change(root, 'README.md', 'changed\n');
  eq('UI-WEB-32 a change outside every entity is skipped', SKIPPED, out(select(root)));
}
{
  const root = repo();
  change(root, `${HOME}/design/home.css`, '.home { }\n');
  const r = select(root);
  eq('UI-WEB-286 UI-WEB-288 a changed file of a screen selects that screen and no element: no end before the build', `screen ${HOME}`, out(r));
  eq('UI-WEB-288 the run is not the skipped one: exit 0 and a line naming the screen', 0, r.status);
  const baseline = repo();
  change(baseline, `${ABOUT}/design/baselines/default@1280.png`, 'x');
  eq('UI-WEB-286 UI-AFF-27 UI-SCB-3 a baseline added in the design folder of a screen selects that screen and no element, and is no full run', `screen ${ABOUT}`, out(select(baseline)));
  const edited = repo();
  change(edited, `${HOME}/design/samples/default.html`, '<p>new</p>');
  eq('UI-WEB-286 UI-AFF-27 a changed sample of a screen selects that screen', `screen ${HOME}`, out(select(edited)));
  const removed = repo(undefined, [`${HOME}/design/baselines/default@390.png`]);
  fs.rmSync(path.join(removed, ...`${HOME}/design/baselines/default@390.png`.split('/')));
  fx.commitAll(removed, 'delete a file');
  eq('UI-WEB-286 a deleted file of a screen selects that screen', `screen ${HOME}`, out(select(removed)));
  const renamed = repo(undefined, [`${ABOUT}/design/baselines/default@390.png`]);
  fx.git(renamed, 'mv', `${ABOUT}/design/baselines/default@390.png`, `${ABOUT}/design/baselines/default@1280.png`);
  fx.commitAll(renamed, 'rename a file');
  eq('UI-WEB-286 a renamed file of a screen selects that screen', `screen ${ABOUT}`, out(select(renamed)));
}
{
  // The layout: its own file selects it and the screens that name it, and a changed screen selects no layout (UI-WEB-287)
  const root = repo();
  change(root, `${MAIN}/design/main.css`, '.main { }\n');
  eq('UI-WEB-286 a changed file of a layout selects that layout and every screen that names it in layout, and no other layout or screen', `layout ${MAIN}\nscreen ${HOME}`, out(select(root)));
  const side = repo();
  change(side, `${SIDE}/design/baselines/default@390.png`, 'x');
  eq('UI-WEB-286 UI-WEB-287 the other layout selects its own screen', `layout ${SIDE}\nscreen ${ABOUT}`, out(select(side)));
  const home = repo();
  change(home, `${HOME}/design/home.css`, '.home { }\n');
  check('UI-WEB-287 a changed screen selects no layout', !/^layout /m.test(out(select(home))), out(select(home)));
}
{
  // The element of the run: directly and through a chain of `uses` (UI-WEB-286, UI-BRD-8)
  const direct = repo();
  change(direct, 'src/ui/base/controls/lone/design/lone.css', '.lone { color: red; }\n');
  eq('UI-WEB-286 a screen that uses an element of the run is selected, in byte order after the element IDs', `DS-LONE\nscreen ${ABOUT}`, out(select(direct)));
  const chain = repo();
  change(chain, 'src/ui/base/controls/btn/design/btn.css', '.btn { color: red; }\n');
  eq('UI-WEB-286 a screen that uses a block that uses the element is selected too, and a screen that uses neither is not', `DS-BTN\nDS-CARD\nscreen ${HOME}`, out(select(chain)));
  const block = repo();
  change(block, `${PANEL}/design/panel.css`, '.panel { color: red; }\n');
  eq('UI-WEB-286 UI-WEB-31 a changed block selects the screen that uses it', `DS-PANEL\nscreen ${HOME}`, out(select(block)));
  const fine = repo();
  change(fine, 'src/ui/base/controls/card/design/card.css', '.card { color: red; }\n');
  eq('UI-WEB-286 an element that no screen uses selects no screen', 'DS-CARD', out(select(fine)));
}
{
  // UI-WEB-39, UI-WEB-286: the changed config; UI-WEB-287: the full run and the release run
  const everything = `DS-BTN\nDS-CARD\nDS-LONE\nDS-PANEL\nlayout ${MAIN}\nlayout ${SIDE}\nscreen ${ABOUT}\nscreen ${HOME}`;
  const root = repo();
  change(root, '.claude/ui-web.json', { viewport: '640x480', screenWidths: [1280] });
  eq('UI-WEB-39 UI-WEB-286 a changed web config selects every element, every screen and every layout', everything, out(select(root)));
  const tokens = repo();
  change(tokens, 'design/tokens/t.json', '{"a":{"$value":"2"}}');
  eq('UI-WEB-287 a full run verdict selects every screen and every layout', everything, out(select(tokens)));
  eq('UI-WEB-287 UI-WEB-31 --full selects every screen and every layout, after the elements', everything, out(run(SCRIPT, ['--root', project([390]), 'select', '--full'])));
  const empty = tmp('ui-web-no-screens');
  fx.git(empty, 'init', '-q', '-b', 'main');
  eq('UI-WEB-287 a project with no screen and no layout prints the element IDs alone', 'DS-BTN\nDS-CARD\nDS-LONE', out(run(SCRIPT, ['--root', (() => { const p = fx.project({ layer: false }); return p; })(), 'select', '--full'])));
}

// ---- UI-WEB-282, UI-WEB-283, UI-WEB-284, UI-WEB-285: compare ------------------------------------------------------------------------------------
{
  const root = project([1280, 390]);
  const r = compare(root, ALL_SCREENS);
  const expected = NAMES.slice().sort().flatMap((p) => [`MISSING-BASELINE ${p} default@1280`, `MISSING-BASELINE ${p} default@390`]).join('\n');
  eq('UI-WEB-284 UI-WEB-30 a state with a story and no baseline is a MISSING-BASELINE per width, the state field being <state>@<width>, sorted with the others', expected, out(r));
  eq('UI-WEB-284 the findings fail the run', 1, r.status);
  for (const p of NAMES) {
    for (const w of [1280, 390]) check(`UI-WEB-285 the proposed baseline ${p}/default@${w}.png is written to --out`, fs.existsSync(path.join(root, 'result', ...p.split('/'), `default@${w}.png`)));
  }
  check('UI-WEB-285 UI-SCB-2 the check wrote no baseline into the entity folders', NAMES.every((p) => !fs.existsSync(path.join(root, ...p.split('/'), 'design', 'baselines'))));
  check('UI-WEB-284 no STALE-BASELINE and no debt line is printed for a screen or a layout', !/STALE-BASELINE|DEBT-/.test(out(r)), out(r));

  adoptScreens(root);
  const ok = compare(root, ALL_SCREENS);
  eq('UI-WEB-282 UI-WEB-283 UI-WEB-284 with the baselines committed every image counts in the N of the OK line: 4 entities at 2 widths', cleanOk(8), out(ok));
  eq('UI-WEB-282 the clean run exits 0', 0, ok.status);

  // a page that changed at one width only
  stories(root, { 'home--default': { importPath: `./${HOME_STORIES}`, ds: null, screen: HOME, state: 'default', color: '10,20,30', geometry: EMPTY_PAGE, screenColors: { 390: '200,0,0' } } });
  const bad = compare(root, ALL_SCREENS);
  eq('UI-WEB-282 UI-WEB-284 a screen whose page changed at one width is a MISMATCH at that width with the story file, the path and <state>@<width>, and nothing at the other', `MISMATCH ${HOME}/home.stories.tsx ${HOME} default@390`, out(bad));
  eq('UI-WEB-284 the MISMATCH fails the run', 1, bad.status);
  check('UI-WEB-285 the difference image of the MISMATCH is written to --out', fs.existsSync(path.join(root, 'result', 'diff', ...HOME.split('/'), 'default@390.png')));
  eq('UI-WEB-285 the proposed baseline of the changed page is the new rendering, not the committed one', true, fs.readFileSync(path.join(root, 'result', ...HOME.split('/'), 'default@390.png')).equals(fs.readFileSync(path.join(root, 'result', ...HOME.split('/'), 'default@390.png'))) && !fs.readFileSync(path.join(root, 'result', ...HOME.split('/'), 'default@390.png')).equals(fs.readFileSync(path.join(root, ...HOME.split('/'), 'design', 'baselines', 'default@390.png'))));
  const rel = compare(root, ALL_SCREENS, ['--release']);
  eq('UI-WEB-284 UI-WEB-62 the exception of the debt lines does not apply: the release run reports the same MISMATCH', out(bad), out(rel));
  eq('UI-WEB-284 the release run fails', 1, rel.status);
  stories(root);
  eq('UI-WEB-282 a page that equals its baseline again is clean', cleanOk(8), out(compare(root, ALL_SCREENS)));
  const logFile = path.join(root, 'fake.log');
  fs.rmSync(logFile, { force: true });
  compare(root, ALL_SCREENS, [], { UI_WEB_FAKE_LOG: logFile });
  const calls = fs.readFileSync(logFile, 'utf8').split('\n').filter((l) => l.startsWith('screenStory '));
  eq('UI-WEB-282 each story is rendered at each width of the key, once', ['about--default 1280', 'about--default 390', 'home--default 1280', 'home--default 390', 'main--default 1280', 'main--default 390', 'side--default 1280', 'side--default 390'].join('|'), calls.map((l) => l.slice('screenStory '.length)).sort().join('|'));
}
{
  // UI-WEB-281: without the key the viewport width; UI-WEB-283: a file that is no baseline of a declared state and a configured width is judged by nothing
  const root = project(null);
  const r = compare(root, ALL_SCREENS);
  eq('UI-WEB-281 UI-WEB-284 without the key the width is that of viewport (640)', NAMES.slice().sort().map((p) => `MISSING-BASELINE ${p} default@640`).join('\n'), out(r));
  adoptScreens(root);
  eq('UI-WEB-281 the baselines at the viewport width pass', cleanOk(4), out(compare(root, ALL_SCREENS)));
  const orphans = ['default@1280.png', 'default@390.png', 'gone@640.png', 'default@639.png', 'default.png', 'notes.txt'];
  for (const name of orphans) put(root, `${HOME}/design/baselines/${name}`, 'not a baseline of this run');
  eq('UI-WEB-283 a file of a width that is not configured, of a state that no longer exists, or of another name is judged by nothing: no finding', cleanOk(4), out(compare(root, ALL_SCREENS)));
  const keyed = project([390]);
  adoptScreens(compare(keyed, ALL_SCREENS) && keyed);
  put(keyed, `${HOME}/design/baselines/default@640.png`, 'the width removed from the key');
  eq('UI-WEB-283 a baseline of a width removed from screenWidths is judged by nothing', cleanOk(4), out(compare(keyed, ALL_SCREENS)));
}
{
  // UI-WEB-282, UI-WEB-288, UI-WEB-139: only the screens and layouts of the run are compared; no list, no screen comparison
  const root = project([390]);
  const some = compare(root, [`layout ${MAIN}`]);
  eq('UI-WEB-282 UI-WEB-286 a screen that the run does not select is not compared: only the listed entity is', `MISSING-BASELINE ${MAIN} default@390`, out(some));
  const none = run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'result2'), '--renderer', FAKE]);
  eq('UI-WEB-288 UI-WEB-139 a compare given no screen list compares no screen or layout', cleanOk(0), out(none));
  const list = path.join(root, 'screens.txt');
  put(root, 'screens.txt', 'screen src/features/nowhere/screens/ghost\n');
  const ghost = run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--screens', list, '--out', path.join(root, 'result3'), '--renderer', FAKE]);
  eq('UI-WEB-288 a line of the screen list that names no screen of the project is exit 2', 2, ghost.status);
  put(root, 'screens.txt', 'DS-BTN\n');
  const wrongShape = run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--screens', list, '--out', path.join(root, 'result4'), '--renderer', FAKE]);
  eq('UI-WEB-288 a line of another shape is exit 2', 2, wrongShape.status);
}
{
  // UI-WEB-282, UI-WEB-283, UI-WEB-275, UI-WEB-126, UI-WEB-127: the stories that are compared, rendered or only judged
  const root = project([1280, 390]);
  stories(root, {
    'home--default': { importPath: `./${HOME_STORIES}`, ds: null, screen: HOME, state: 'default', color: '10,20,30', geometry: { instances: [{ id: 'DS-ROW@1', parent: 0, end: { left: 120, right: 200 } }, { id: 'DS-ROW@1', parent: 0, end: { left: 168.5, right: 248.5 } }] } },
    'home--ghost': { importPath: `./${HOME_STORIES}`, ds: null, screen: HOME, state: 'ghost', color: '1,1,1' },
    'home--stateless': { importPath: `./${HOME_STORIES}`, ds: null, screen: HOME, state: null, color: '1,1,1' },
    'home--element': { importPath: `./${HOME_STORIES}`, ds: 'DS-BTN', screen: HOME, state: 'default', color: '255,0,0' },
    'home--pair': { importPath: `./${HOME_STORIES}`, ds: null, screen: HOME, state: 'default,other', color: '1,1,1' },
  });
  const logFile = path.join(root, 'fake.log');
  fs.rmSync(logFile, { force: true });
  const r = compare(root, [`screen ${HOME}`], [], { UI_WEB_FAKE_LOG: logFile });
  const calls = fs.readFileSync(logFile, 'utf8').split('\n').filter((l) => l.startsWith('screenStory ')).map((l) => l.slice('screenStory '.length)).sort();
  eq('UI-WEB-283 UI-WEB-275 a state with no baseline is still rendered at every width, for the geometry rules and the proposed baseline', 'home--default 1280|home--default 390', calls.join('|'));
  const found = lines(r);
  eq('UI-WEB-275 UI-WEB-282 the page is judged by the geometry rules, once for the one violation', 1, found.filter((l) => l.startsWith('GEOMETRY ')).length);
  check('UI-WEB-275 the GEOMETRY line names the story file and the screen path', found.some((l) => l.startsWith(`GEOMETRY row-end-slot ${HOME_STORIES} ${HOME} default `)), out(r));
  check('UI-WEB-283 the missing baselines are reported at both widths', found.includes(`MISSING-BASELINE ${HOME} default@1280`) && found.includes(`MISSING-BASELINE ${HOME} default@390`), out(r));
  eq('UI-WEB-283 a state with a story and no declaration is the UNDECLARED-STATE finding of UI-WEB-125, once per story, and no MISSING-BASELINE', 1, found.filter((l) => l.includes(' ghost')).length);
  check('UI-WEB-126 UI-WEB-127 the stories of the selected screen are judged for UNDECLARED-STATE without --release', found.includes(`UNDECLARED-STATE ${HOME_STORIES} ${HOME} ghost`), out(r));
  check('UI-WEB-127 a story with no state, a story with ds and a story whose state is a list name no screen state: they are compared with nothing', !found.some((l) => /stateless|home--element|default,other/.test(l) && /MISSING-BASELINE|MISMATCH/.test(l)), out(r));
  const other = compare(root, [`layout ${MAIN}`], []);
  check('UI-WEB-126 the stories of a screen the run does not select are not judged without --release', !/UNDECLARED-STATE/.test(out(other)), out(other));
}
{
  // UI-WEB-285, UI-SCB-2: --out inside the baselines folder of a screen or a layout is still refused
  const root = project([390]);
  for (const entity of [HOME, MAIN]) {
    put(root, 'elements.txt', '');
    put(root, 'screens.txt', '');
    const r = run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--screens', path.join(root, 'screens.txt'), '--out', path.join(root, ...entity.split('/'), 'design', 'baselines'), '--renderer', FAKE]);
    eq(`UI-WEB-285 UI-SCB-2 an --out inside the design/baselines folder of ${entity} is exit 2`, 2, r.status);
    check(`UI-SCB-2 the refusal names the baselines folder of ${entity}`, r.stderr.includes('baselines folder'), r.stderr);
  }
}
{
  // UI-WEB-30, UI-WEB-62, UI-WEB-290: an element debt line stays non-failing beside the failing finding of a screen
  const root = project([390]);
  put(root, 'elements.txt', 'DS-BTN\n');
  const both = (args) => run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--screens', path.join(root, 'screens.txt'), '--out', path.join(root, 'r'), '--renderer', FAKE].concat(args || []));
  put(root, 'screens.txt', '');
  fs.rmSync(path.join(root, 'r'), { recursive: true, force: true });
  both();
  fx.adopt(root, path.join(root, 'r'));
  put(root, 'src/ui/base/controls/btn/design/btn.json', Object.assign({}, JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8')), { version: 4 }));
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@2\nexport const Btn = 1;\n');
  stories(root, { 'btn--default': { color: '9,9,9' } });
  const debtOnly = both();
  eq('UI-WEB-290 UI-WEB-62 without --release the mismatch of an older declaration is a debt line and the run exits 0', 0, debtOnly.status);
  check('UI-WEB-290 the debt line is printed', lines(debtOnly)[0] === 'DEBT-MISMATCH src/btn/btn.tsx DS-BTN@2 default, current version is 4', out(debtOnly));
  put(root, 'screens.txt', `screen ${HOME}\n`);
  const mixed = both();
  eq('UI-WEB-290 UI-WEB-284 beside a debt line the MISSING-BASELINE of a screen still fails the run', 1, mixed.status);
  eq('UI-WEB-290 UI-WEB-30 both lines are printed, sorted by line text in byte order', `DEBT-MISMATCH src/btn/btn.tsx DS-BTN@2 default, current version is 4\nMISSING-BASELINE ${HOME} default@390`, out(mixed));
}

// ---- UI-WEB-287, UI-WEB-288, UI-BRD-83, UI-BRD-29, UI-SCB-1, UI-WEB-25, UI-WEB-29: the shape of the code and of the job ------------------------------------
{
  const job = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots-job.sh'), 'utf8');
  check('UI-WEB-288 the job hands the screens and layouts of select to compare in their own file', /--screens "\$OUT\/screens\.txt"/.test(job) && /select\.txt/.test(job));
  const full = job.split('\n  full)')[1].split(';;')[0];
  check('UI-WEB-287 the release job runs select --full, which selects every screen and layout', full.includes('select_args="--full"') && full.includes('compare_args="--release"'));
  const board = fs.readFileSync(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-board.cjs'), 'utf8');
  check('UI-BRD-83 the board reads boardWidths and the screenshot comparison does not', /boardWidths/.test(board) && !/boardWidths/.test(fs.readFileSync(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screenshots-core.cjs'), 'utf8')) && !/boardWidths/.test(fs.readFileSync(SCRIPT, 'utf8')));
  const boardsFixture = project([390]);
  put(boardsFixture, '.claude/ui-web.json', { viewport: '640x480', screenWidths: [390], boardWidths: [1000, 2000] });
  eq('UI-BRD-83 UI-WEB-281 a screen is compared at screenWidths and never at the widths of boardWidths', NAMES.slice().sort().map((p) => `MISSING-BASELINE ${p} default@390`).join('\n'), out(compare(boardsFixture, ALL_SCREENS)));
}
{
  // UI-SCB-1, UI-WEB-25, UI-WEB-29, UI-BRD-29: the baselines of an element are still `<state>.png` and a screen story is no element story
  const root = project([390]);
  put(root, `${HOME}/design/baselines/default.png`, 'x');
  put(root, 'elements.txt', '');
  const elements = run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'r'), '--renderer', FAKE]);
  eq('UI-SCB-1 UI-WEB-25 UI-WEB-29 UI-BRD-29 a run of the elements compares no story of a screen with a <state>.png and reports nothing for it', cleanOk(0), out(elements));
}
{
  // UI-WEB-292, UI-WEB-293: the state stories are found by one call that opens no story; without the call (or when it fails, or leaves a hole)
  // every story is opened, and one line on stderr says so; the stories found, the screens compared and the findings are the same.
  const root = project([1280, 390]);
  stories(root, {
    'home--ghost': { importPath: `./${HOME_STORIES}`, ds: null, screen: HOME, state: 'ghost', color: '1,1,1' },
    'home--stateless': { importPath: `./${HOME_STORIES}`, ds: null, screen: HOME, state: null, color: '1,1,1' },
    'home--element': { importPath: `./${HOME_STORIES}`, ds: 'DS-BTN', screen: HOME, state: 'default', color: '255,0,0' },
    'misc--plain': { importPath: './src/misc/misc.stories.tsx', ds: null, screen: null, state: null, color: '1,1,1' },
  });
  const logFile = path.join(root, 'fake.log');
  const withLog = (mode, listed, args) => {
    fs.rmSync(logFile, { force: true });
    const r = compare(root, listed, args, Object.assign({ UI_WEB_FAKE_LOG: logFile }, mode === null ? {} : { UI_WEB_FAKE_ALL: mode }));
    return { r, calls: fs.readFileSync(logFile, 'utf8').split('\n').filter((l) => l !== '') };
  };
  const opened = (calls) => calls.filter((l) => l.startsWith('params ')).map((l) => l.slice('params '.length));
  const ALL_STORIES = ['about--default', 'btn--default', 'btn--hover', 'btn--other', 'card--default', 'home--default', 'home--element', 'home--ghost', 'home--stateless', 'main--default', 'misc--plain', 'side--default'];
  // The stories with a state: the one call gives their parameters, and the geometry rules still need the page of each (UI-WEB-275).
  const WITH_STATE = ['about--default', 'btn--default', 'btn--hover', 'card--default', 'home--default', 'home--element', 'home--ghost', 'main--default', 'side--default'];
  const LINE = 'ui-web-screenshots: slow story lookup, every story is opened: ';

  const fast = withLog(null, ALL_SCREENS);
  eq('UI-WEB-292 the parameters of the stories are read in one call, with the number of the stories of the index', 'allParams 12', fast.calls.find((l) => l.startsWith('allParams')));
  eq('UI-WEB-292 no story is opened to find the state stories', '', opened(fast.calls).join('|'));
  eq('UI-WEB-293 a run that uses the one call writes no line about a slow lookup', '', fast.r.stderr);
  eq('UI-WEB-292 the one call is made once per run', 1, fast.calls.filter((l) => l.startsWith('allParams')).length);

  for (const [mode, reason] of [['none', 'the renderer has no one-call read of the story parameters'], ['fail', 'the preview has no extract call'], ['hole', 'the call gave no usable parameters for the story about--default']]) {
    const slow = withLog(mode, ALL_SCREENS);
    eq(`UI-WEB-293 (${mode}) the line names the cause, is the only thing written to stderr and is written once`, `${LINE}${reason}\n`, slow.r.stderr);
    eq(`UI-WEB-293 (${mode}) every story of the index is opened, in byte order of the story id, with no text-match prefilter`, ALL_STORIES.join('|'), opened(slow.calls).join('|'));
    eq(`UI-WEB-293 UI-WEB-292 (${mode}) the stories found, the screens compared and the findings are those of the one call`, out(fast.r), out(slow.r));
    eq(`UI-WEB-293 UI-WEB-292 (${mode}) the exit code is that of the one call`, fast.r.status, slow.r.status);
    const order = slow.calls.findIndex((l) => l.startsWith('params '));
    eq(`UI-WEB-293 (${mode}) the stories are rendered after the lookup`, true, slow.calls.findIndex((l) => l.startsWith('screenStory ')) > order);
  }
  // The same through --release (UI-WEB-126): the one call reads every story of the build; a story is opened only for the geometry of its page.
  const rel = withLog(null, ALL_SCREENS, ['--release']);
  eq('UI-WEB-292 UI-WEB-126 the release run uses the same one call, and opens only the state stories, for the page of the geometry rules', `1 ${WITH_STATE.join('|')}`, `${rel.calls.filter((l) => l.startsWith('allParams')).length} ${opened(rel.calls).join('|')}`);
  const relSlow = withLog('none', ALL_SCREENS, ['--release']);
  eq('UI-WEB-293 UI-WEB-126 the release run without the call opens every story', ALL_STORIES.join('|'), opened(relSlow.calls).join('|'));
  eq('UI-WEB-292 UI-WEB-126 the release run finds the same findings with either lookup', out(rel.r), out(relSlow.r));
  // The findings that depend on the parameters of the stories are the same: the undeclared state of a story of the selected screen is judged.
  check('UI-WEB-292 UI-WEB-126 the story with an undeclared state is judged from the parameters of the one call', out(fast.r).includes(`UNDECLARED-STATE ${HOME_STORIES} ${HOME} ghost`), out(fast.r));
  // A run that selects no screen reads no parameters at all
  const noScreens = withLog(null, []);
  eq('UI-WEB-292 a run that selects no screen and no layout makes no one-call read and writes no line', '0 ', `${noScreens.calls.filter((l) => l.startsWith('allParams')).length} ${noScreens.r.stderr}`);
}

finish('screen and layout state stories are compared whole page at each configured width (screenWidths, else the viewport) with design/baselines/<state>@<width>.png: MISSING-BASELINE and MISMATCH per <state>@<width>, orphan files judged by nothing, proposed baselines in --out, select by own files, used elements, layout and config, the full and release run, and the config key validated');
