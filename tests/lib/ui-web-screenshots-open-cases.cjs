// tests/lib/ui-web-screenshots-open-cases.cjs — a story that does not open in time in `compare` (facts UI-WEB-685 to UI-WEB-689, and
// UI-LAY-15 to UI-LAY-17 as they hold there): the second attempt, the STORY-FAILED line, what is not judged from it, the stop after
// 5 stories in the serial order, with 1 and with 4 workers. Required by tests/lib/ui-web-screenshots-cases.cjs, on whose counters the
// cases register. The stories that do not open are those of tests/lib/fake-renderer.cjs (`hang`). Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, put, run } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const SCRIPT = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const FAKE = path.join(__dirname, 'fake-renderer.cjs');
const CONCURRENT = path.join(__dirname, 'fake-concurrent-renderer.cjs');
const SCREEN = 'src/features/profile/screens/home';
const LAYOUT = 'src/app/layouts/main';

function listing(dir) {
  const files = {};
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r); else files[r] = fs.readFileSync(path.join(d, e.name)).toString('base64');
    }
  };
  if (fs.existsSync(dir)) walk(dir, '');
  return files;
}

// `compare` of the three elements; `workers` 1 runs the plain fake, more the one that answers out of order. `prepare` (optional) puts
// something into the emptied output directory before the run.
function compare(root, workers, args = [], env = {}, { renderer = workers === 1 ? FAKE : CONCURRENT, prepare = null } = {}) {
  fs.rmSync(path.join(root, 'result'), { recursive: true, force: true });
  if (prepare !== null) prepare(path.join(root, 'result'));
  put(root, 'elements.txt', 'DS-BTN\nDS-CARD\nDS-LONE\n');
  const log = path.join(root, 'fake.log');
  fs.rmSync(log, { force: true });
  const r = run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'result'),
    '--renderer', renderer].concat(args), { env: Object.assign({}, process.env, { UI_RENDER_WORKERS: String(workers), UI_WEB_FAKE_LOG: log }, env) });
  return { status: r.status, stdout: r.stdout.trim(), stderr: r.stderr.trim(), files: listing(path.join(root, 'result')), calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [] };
}
const count = (r, call) => r.calls.filter((c) => c === call).length;
const project = (stories) => {
  const root = fx.project({ layer: false });
  fx.storybook(root, stories);
  return root;
};
const adopted = (root) => {
  compare(root, 1);
  fx.adopt(root, path.join(root, 'result'));
  return root;
};
// A project with one layout, which is compared as a screen is and has no sample pair: a story of it that fails to render ends the run.
function layoutProject() {
  const root = fx.project({ layer: false });
  put(root, `${LAYOUT}/design/samples/default.html`, '<p></p>');
  put(root, `${LAYOUT}/design/main.json`, { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: `${LAYOUT}/design/samples/default.html` }] });
  put(root, 'screens.txt', `layout ${LAYOUT}\n`);
  return root;
}
const layoutStory = { importPath: `./${LAYOUT}/main.stories.tsx`, ds: null, screen: LAYOUT, state: 'default', color: '1,2,3' };
const same = (what, one, four) => {
  eq(`UI-LAY-9 UI-WEB-689 ${what}: 1 and 4 workers give the same findings and exit`, `${one.status}|${one.stdout}`, `${four.status}|${four.stdout}`);
  eq(`UI-LAY-9 UI-WEB-688 ${what}: and the same lines on standard error`, one.stderr, four.stderr);
  eq(`UI-LAY-9 ${what}: and the same files`, Object.keys(one.files).sort().join(' '), Object.keys(four.files).sort().join(' '));
  eq(`UI-LAY-9 ${what}: with the same bytes`, true, Object.keys(one.files).every((f) => one.files[f] === four.files[f]));
};

{
  // answers late once
  const root = adopted(project());
  const plain = compare(root, 1);
  fx.storybook(root, { 'btn--hover': { hang: 1 } });
  const one = compare(root, 1);
  eq('UI-LAY-15 UI-WEB-685 a story that opens at the second attempt is judged as any other', `${plain.status}|${plain.stdout}`, `${one.status}|${one.stdout}`);
  eq('UI-WEB-688 one line says that it took two', 'ui-web-screenshots: story btn--hover opened at the second attempt', one.stderr);
  eq('UI-LAY-15 it was opened twice', 2, count(one, 'story btn--hover'));
  eq('UI-LAY-15 the files are those of a run where it answers at once', JSON.stringify(plain.files), JSON.stringify(one.files));
}
{
  // never answers
  const root = adopted(project());
  fx.storybook(root, { 'btn--hover': { hang: -1 } });
  const one = compare(root, 1);
  eq('UI-WEB-686 UI-WEB-687 UI-LAY-16 a story that never opens is its own line, and no MISSING-STORY for its component', 'STORY-FAILED src/btn/btn.tsx btn--hover open', one.stdout);
  eq('UI-WEB-686 the exit is 1', 1, one.status);
  eq('UI-LAY-16 nothing on standard error, no stack trace', '', one.stderr);
  eq('UI-LAY-15 it was opened twice, not more', 2, count(one, 'story btn--hover'));
  check('UI-LAY-16 the other stories are compared', ['stories/src/card/card.tsx/DS-CARD/default.png', 'stories/src/btn/btn.tsx/DS-BTN/default.png'].every((f) => f in one.files), Object.keys(one.files).join(' '));
  check('UI-WEB-687 no image of the story that did not open', !('stories/src/btn/btn.tsx/DS-BTN/hover.png' in one.files), Object.keys(one.files).join(' '));
  same('one story never opens', one, compare(root, 4));
}
{
  // a story that did not open is not looked up again, and a story of no component is named by its file (release run)
  const root = adopted(project());
  fx.storybook(root, { 'btn--hover': { hang: -1 }, 'zz--x': { importPath: './src/zz/zz.stories.tsx', ds: null, state: null, color: null, hang: -1, hangOn: ['params'] } });
  const r = compare(root, 1, ['--release'], { UI_WEB_FAKE_ALL: 'none' });
  eq('UI-WEB-685 UI-WEB-686 a story read for its parameters that did not open twice is named by the story file when no component holds it',
    'STORY-FAILED src/btn/btn.tsx btn--hover open\nSTORY-FAILED src/zz/zz.stories.tsx zz--x open', r.stdout);
  eq('UI-WEB-685 a story that failed is not opened again by the parameter lookup', 0, count(r, 'params btn--hover'));
  eq('UI-LAY-15 the lookup opened the other one twice', 2, count(r, 'params zz--x'));
}
{
  // two components hold one stories file: the first in byte order names the line
  const root = adopted(project());
  put(root, 'src/btn/btn.jsx', '// implements DS-BTN@1\nexport const Btn = 1;\n');
  fx.storybook(root, { 'btn--hover': { hang: -1 } });
  eq('UI-WEB-686 the component first in byte order', 'STORY-FAILED src/btn/btn.jsx btn--hover open', compare(root, 1).stdout.split('\n').filter((l) => l.startsWith('STORY-FAILED'))[0]);
}
{
  // the stop
  const extra = {};
  for (let i = 1; i <= 6; i++) extra[`btn--s${i}`] = { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'default', color: '255,0,0', hang: -1 };
  const root = adopted(project());
  fx.storybook(root, extra);
  const one = compare(root, 1);
  eq('UI-WEB-30 UI-LAY-17 UI-WEB-687 UI-WEB-689 the run stops at the fifth: the findings up to it, none of a later state', Array.from({ length: 5 }, (_, i) => `STORY-FAILED src/btn/btn.tsx btn--s${i + 1} open`).join('\n'), one.stdout);
  eq('UI-LAY-17 the run is red', 1, one.status);
  eq('UI-WEB-688 UI-WEB-689 the stop line names the five and counts the states left: the two of the button, the card and the lone one',
    `ui-web-screenshots: stopped after 5 states that did not open: ${[1, 2, 3, 4, 5].map((i) => `story btn--s${i}`).join(', ')}; 4 not checked`, one.stderr);
  eq('UI-LAY-17 no story after the fifth is started', 0, count(one, 'story btn--s6'));
  eq('UI-WEB-689 nor a sample of a later state', 0, one.calls.filter((c) => c.startsWith('sample hover.html') || c.startsWith('sample default.html DS-CARD')).length);
  eq('UI-LAY-17 nothing of a state after the fifth is written', 'DS-BTN/default.png stories/src/btn/btn.tsx/DS-BTN/default.png', Object.keys(one.files).sort().join(' '));
  const four = compare(root, 4);
  same('the stop', one, four);
  const forgotten = four.calls.filter((c) => c.startsWith('forget '));
  eq('UI-WEB-647 a stopped run takes back what a worker had done of a later story, once', 1, forgotten.length);
  eq('UI-WEB-647 the story after the fifth is taken back exactly when it was rendered', count(four, 'story btn--s6') > 0, forgotten[0].includes('story:btn--s6'));
  check('UI-WEB-647 nothing before the stop is taken back', !/story:btn--(default|other|s[1-5])\b/.test(forgotten[0]), forgotten[0]);

  // a release run that stops in the first phase starts no later one
  const release = compare(root, 1, ['--release'], { UI_WEB_FAKE_ALL: 'none' });
  eq('UI-WEB-689 a later phase of a stopped run does not start', 0, release.calls.filter((c) => c.startsWith('params ')).length);
}
{
  // the stop counts in the serial order: stories of a later state that fail first do not move it
  const root = adopted(project());
  const stories = {};
  for (let i = 1; i <= 5; i++) stories[`card--s${i}`] = { importPath: './src/card/card.stories.tsx', ds: 'DS-CARD', state: 'default', color: '0,255,0', hang: -1 };
  fx.storybook(root, Object.assign(stories, { 'btn--hover': { hang: -1 } }));
  same('failures in two states', compare(root, 1), compare(root, 4));
}
{
  // a screen story that does not open at one width, and at none
  const root = fx.project({ layer: false });
  put(root, '.claude/ui-web.json', { viewport: '640x480', screenWidths: [390, 800] });
  const EMPTY = { instances: [], drift: JSON.stringify({ blocks: [], scrollWidth: 0, clientWidth: 0 }) };
  put(root, `${SCREEN}/design/samples/default.html`, `<p></p><!--drift ${JSON.stringify(EMPTY)}-->`);
  put(root, `${SCREEN}/design/home.json`, { level: 'screen', route: '/home', layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: `${SCREEN}/design/samples/default.html` }] });
  const home = { importPath: `./${SCREEN}/home.stories.tsx`, ds: null, screen: SCREEN, state: 'default', color: '1,2,3', geometry: EMPTY };
  const screens = (extra) => {
    fx.storybook(root, { 'home--default': Object.assign({}, home, extra) });
    put(root, 'screens.txt', `screen ${SCREEN}\n`);
    return ['--screens', path.join(root, 'screens.txt')];
  };
  const oneWidth = compare(root, 1, screens({ hangAt: { 390: -1 } }));
  eq('UI-WEB-316 UI-WEB-685 UI-WEB-686 UI-WEB-687 the width that opened is judged, the other gives no line and no drift `render` line',
    [`MISSING-BASELINE ${SCREEN} default@800`, `STORY-FAILED ${SCREEN}/home.stories.tsx home--default open`].join(','),
    oneWidth.stdout.split('\n').filter((l) => l.includes(SCREEN)).sort().join(','));
  check('UI-WEB-687 no image of the width that did not open', !Object.keys(oneWidth.files).some((f) => f.endsWith('default@390.png')), Object.keys(oneWidth.files).join(' '));
  const none = compare(root, 1, screens({ hang: -1, hangOn: ['screenStory'] }));
  eq('UI-WEB-686 a story gets one line however many renders did not open', 1, none.stdout.split('\n').filter((l) => l.includes('home--default')).length);

  // the stop in the screen phase and in the lookup before it
  const many = {};
  for (let i = 1; i <= 6; i++) many[`home--s${i}`] = Object.assign({}, home, { hang: -1, hangOn: ['screenStory'] });
  fx.storybook(root, many);
  const stopped = compare(root, 1, ['--screens', path.join(root, 'screens.txt')]);
  eq('UI-WEB-689 the stop in the screens counts the renders left: the other width of the fifth and both of the sixth',
    `ui-web-screenshots: stopped after 5 states that did not open: ${[1, 2, 3, 4, 5].map((i) => `story home--s${i}`).join(', ')}; 3 not checked`, stopped.stderr);
  eq('UI-LAY-17 no screen story after the fifth is started', 0, stopped.calls.filter((c) => c.startsWith('screenStory home--s6 ')).length);
  const slow = { UI_WEB_FAKE_ALL: 'none' };
  same('the stop in the screens', compare(root, 1, ['--screens', path.join(root, 'screens.txt')], slow), compare(root, 4, ['--screens', path.join(root, 'screens.txt')], slow));
  fx.storybook(root, Object.fromEntries(Object.entries(many).map(([id, s]) => [id, Object.assign({}, s, { hangOn: ['params'] })])));
  const lookup = compare(root, 1, ['--screens', path.join(root, 'screens.txt')], { UI_WEB_FAKE_ALL: 'none' });
  eq('UI-WEB-689 a stop in the lookup leaves every screen state at every width unchecked',
    `ui-web-screenshots: stopped after 5 states that did not open: ${[1, 2, 3, 4, 5].map((i) => `story home--s${i}`).join(', ')}; 2 not checked`,
    lookup.stderr.split('\n').filter((l) => !l.includes('slow story lookup')).join('\n'));
  eq('UI-WEB-689 and starts no screen render', 0, lookup.calls.filter((c) => c.startsWith('screenStory ')).length);
}
{
  // a lookup that stops the run: no line of a screen story after the fifth, however many workers had read it
  const root = fx.project({ layer: false });
  put(root, `${SCREEN}/design/samples/default.html`, '<p></p>');
  put(root, `${SCREEN}/design/home.json`, { level: 'screen', route: '/home', layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: `${SCREEN}/design/samples/default.html` }] });
  const home = { importPath: `./${SCREEN}/home.stories.tsx`, ds: null, screen: SCREEN, color: '1,2,3' };
  const stories = {};
  for (let i = 1; i <= 5; i++) stories[`home--s${i}`] = Object.assign({}, home, { state: 'default', hang: -1, hangOn: ['params'] });
  for (let i = 1; i <= 4; i++) stories[`home--z${i}`] = Object.assign({}, home, { state: `nope${i}` });
  fx.storybook(root, stories);
  put(root, 'screens.txt', `screen ${SCREEN}\n`);
  const args = ['--screens', path.join(root, 'screens.txt')];
  const env = { UI_WEB_FAKE_ALL: 'none' };
  const one = compare(root, 1, args, env);
  eq('UI-WEB-689 the lookup stopped the run at the five', 5, one.stdout.split('\n').filter((l) => l.startsWith('STORY-FAILED')).length);
  eq('UI-WEB-689 UI-LAY-17 a stop in the lookup gives no UNDECLARED-STATE of a story after the fifth', '', one.stdout.split('\n').filter((l) => l.startsWith('UNDECLARED-STATE')).join(' '));
  same('a stop in the lookup of the screens', one, compare(root, 4, args, env));
}
{
  // a release run: the read of the parameters succeeded, one width did not open
  const root = layoutProject();
  put(root, '.claude/ui-web.json', { viewport: '640x480', screenWidths: [390, 800] });
  const row = (left) => ({ id: 'DS-ROW@1', parent: 0, end: { left, right: left + 80 } });
  fx.storybook(root, { 'main--default': Object.assign({}, layoutStory, { geometry: { instances: [row(120), row(168)] }, geometryAt: { 800: { instances: [] } }, hangAt: { 390: -1 } }) });
  const args = ['--screens', path.join(root, 'screens.txt'), '--release'];
  const env = { UI_WEB_FAKE_ALL: 'none' };
  const r = compare(root, 1, args, env);
  const lines = r.stdout.split('\n').filter((l) => l.startsWith('GEOMETRY ') || l.startsWith('STORY-FAILED '));
  eq('UI-WEB-685 UI-WEB-687 the geometry lines of the read that succeeded stay when a later render of the story does not open',
    [`GEOMETRY row-end-slot ${LAYOUT}/main.stories.tsx ${LAYOUT} default DS-ROW group=1 left=120,168 right=200,248`, `STORY-FAILED ${LAYOUT}/main.stories.tsx main--default open`].join(','), lines.join(','));
  same('a read that succeeded and a width that did not open', r, compare(root, 4, args, env));
}
{
  // a run that ends in an error: the lines of the second attempts are those before the place of the error
  const root = adopted(project());
  fx.storybook(root, { 'btn--hover': { hang: 1 } });
  const env = { UI_FAKE_FAIL: JSON.stringify({ 'story btn--default': 300 }) };
  const one = compare(root, 1, [], env, { renderer: CONCURRENT });
  eq('UI-LAY-10 the run ends with the error of the story', 'ui-web-screenshots: the call story btn--default failed', one.stderr);
  const four = compare(root, 4, [], env);
  eq('UI-LAY-9 a story after the failing one that took two attempts gives no line with 4 workers either', `${one.status}|${one.stderr}`, `${four.status}|${four.stderr}`);

  // the story before the failing one keeps its line
  fx.storybook(root, { 'btn--default': { hang: 1 } });
  const later = { UI_FAKE_FAIL: JSON.stringify({ 'story btn--hover': 300 }) };
  const before = compare(root, 1, [], later, { renderer: CONCURRENT });
  eq('UI-LAY-9 UI-WEB-688 the line of a story before the failing one is printed', 'ui-web-screenshots: story btn--default opened at the second attempt\nui-web-screenshots: the call story btn--hover failed', before.stderr);
  eq('UI-LAY-9 with 4 workers too', before.stderr, compare(root, 4, [], later).stderr);
}
{
  // the same in the phase of the screens
  const root = layoutProject();
  fx.storybook(root, { 'main--a': layoutStory, 'main--b': Object.assign({}, layoutStory, { hang: 1, hangOn: ['screenStory'] }) });
  const args = ['--screens', path.join(root, 'screens.txt')];
  const env = { UI_WEB_FAKE_ALL: 'none', UI_FAKE_FAIL: JSON.stringify({ 'screenStory main--a 640': 300 }) };
  const one = compare(root, 1, args, env, { renderer: CONCURRENT });
  eq('UI-LAY-10 the run ends with the error of the screen story', 'ui-web-screenshots: the call screenStory main--a 640 failed', one.stderr.split('\n').pop());
  eq('UI-LAY-9 and no line of a screen story after it with 4 workers', one.stderr, compare(root, 4, args, env).stderr);
}
{
  // what the stop left waiting is judged after the work, and a failure of that judgement is not lost
  const extra = {};
  for (let i = 1; i <= 6; i++) extra[`btn--s${i}`] = { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'default', color: '255,0,0', hang: -1 };
  const root = adopted(project());
  fx.storybook(root, extra);
  // A directory where the picture of a story is to be written.
  const prepare = (out) => fs.mkdirSync(path.join(out, 'stories', 'src', 'btn', 'btn.tsx', 'DS-BTN', 'default.png'), { recursive: true });
  for (const workers of [1, 4]) {
    const r = compare(root, workers, [], {}, { prepare });
    check(`UI-LAY-10 a write that fails in a stopped run ends it with its error (${workers} workers)`, r.status !== 0 && /EISDIR/.test(r.stderr) && r.stdout === '', `${r.status}|${r.stdout}|${r.stderr}`);
  }
}
