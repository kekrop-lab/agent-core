// tests/lib/ui-web-story-lookup-browser-cases.cjs — the cases of tests/ui-web-story-lookup-browser.test.sh (Task #1270; facts UI-WEB-292, UI-WEB-293,
// UI-WEB-294, UI-WEB-297, UI-WEB-123): the REAL renderer of stack/ui-web with a REAL Chromium reads the `ds`, `screen` and `state` of every story in ONE call to the
// preview of Storybook on one page (`allStoryParams`), and the result is the same as opening each story and reading its body (`storyParams`).
// The pages are synthetic static pages that stand for a built Storybook: one model of story files (a file's default parameters, an imported object,
// a story's own parameters) is the source of both the `extract` of a fake preview and of the story page, whose decorator is the one of
// templates/storybook-preview.ts. The Storybook build is NOT run here; the call itself was measured on a real build (the MR description).
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright installs them). Without them it prints a SKIP line and exits 0,
// unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.
// Node core only apart from Playwright. Entities are neutral.

'use strict';

const path = require('path');
const { check, eq, tmp, put, finish, reached } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const { BrowserError } = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const renderer = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// The story files of the fake build, as the page source of a model: `shared` is an object a file imports, `files` the files with their default
// parameters (`meta`) and their stories (`parameters`, merged over the meta ones as Storybook merges them).
const MODEL = `
var shared = { screen: 'src/app/home' };
var files = [
  { meta: { screen: 'src/app/home' }, stories: { 'home--default': { state: 'default' }, 'home--empty': { state: 'empty' }, 'home--element': { ds: 'DS-ITEM', state: 'default' } } },
  { meta: shared, stories: { 'shared--default': { state: 'default' } } },
  { meta: { screen: 'src/app/layouts/main', state: 'default' }, stories: { 'main--default': {}, 'main--narrow': { state: 'narrow' }, 'main--moved': { screen: 'src/app/layouts/side', state: 'default' } } },
  { meta: { ds: 'DS-ITEM' }, stories: { 'item--default': { state: 'default' }, 'item--pair': { state: ['pressed', 'secondary'] }, 'item--bad-pair': { state: ['pressed', 3] }, 'item--empty-pair': { state: [] } } },
  { meta: {}, stories: { 'misc--screen-no-state': { screen: 'src/app/home' }, 'misc--state-only': { state: 'default' }, 'misc--number': { ds: 7, screen: 3, state: 'default' }, 'misc--plain': {}, 'misc--screen-array': { screen: 'src/app/home', state: ['default'] }, 'misc--empty-text': { screen: '', state: '' } } },
];
function allStories() {
  var all = {};
  files.forEach(function (f) { Object.keys(f.stories).forEach(function (id) { all[id] = Object.assign({}, f.meta, f.stories[id]); }); });
  return all;
}
`;

// The decorator of templates/storybook-preview.ts, as it is there.
const DECORATOR = `
function decorate(parameters) {
  var ds = parameters.ds, screen = parameters.screen, state = parameters.state, body = document.body;
  function set(name, value) { if (typeof value === 'string') body.setAttribute(name, value); else body.removeAttribute(name); }
  set('data-ui-web-ds', ds);
  set('data-ui-web-screen', screen);
  var combination = typeof ds === 'string' && Array.isArray(state) && state.length > 0 && state.every(function (n) { return typeof n === 'string'; });
  set('data-ui-web-state', typeof ds === 'string' || typeof screen === 'string' ? (combination ? state.join(',') : state) : undefined);
}
`;

const page = (preview) => `<!doctype html><html><head><meta charset="utf-8"></head><body>
<div id="storybook-root"></div>
<script>
${MODEL}
${DECORATOR}
var id = new URLSearchParams(location.search).get('id');
var all = allStories();
${preview}
if (id !== null && all[id]) { decorate(all[id]); document.getElementById('storybook-root').appendChild(document.createElement('div')); document.body.className = 'sb-show-main'; }
else if (id !== null) document.body.className = 'sb-show-errordisplay';
</script></body></html>
`;

// A preview as Storybook 10 has it: the object exists at once, the store a moment later, and `extract` gives the prepared stories (with their
// merged `parameters`) of every story of the index, a docs-only one included with the option.
const PREVIEW = `
var calls = [];
window.__CALLS__ = calls;
window.__STORYBOOK_PREVIEW__ = {
  storyStoreValue: null,
  extract: function (options) {
    calls.push(JSON.stringify(options));
    if (!window.__STORYBOOK_PREVIEW__.storyStoreValue) return Promise.reject(new Error('not initialised'));
    return Promise.resolve().then(function () {
      var out = {};
      Object.keys(all).forEach(function (k) { out[k] = { id: k, parameters: Object.assign({ unrelated: function () {} }, all[k]) }; });
      return out;
    });
  },
};
setTimeout(function () { window.__STORYBOOK_PREVIEW__.storyStoreValue = {}; }, 300);
`;

async function main() {
  const playwright = available('playwright');
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-WEB-292 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-web-story-lookup cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    // A skip is a deliberate end without the summary: lift the guard.
    reached();
    return;
  }

  const root = tmp('ui-web-story-lookup');
  const sb = path.join(root, 'storybook-static');
  put(sb, 'iframe.html', page(PREVIEW));
  const noCall = path.join(root, 'no-call');
  put(noCall, 'iframe.html', page('window.__STORYBOOK_PREVIEW__ = { storyStoreValue: {} };'));
  const failing = path.join(root, 'failing');
  put(failing, 'iframe.html', page(`window.__STORYBOOK_PREVIEW__ = { storyStoreValue: {}, extract: function () { return Promise.reject(new Error('a story file failed to load')); } };`));

  // The ids of the model, as the engine passes them (the story index of the build, sorted)
  const ids = [
    'home--default', 'home--empty', 'home--element', 'shared--default', 'main--default', 'main--narrow', 'main--moved', 'item--default', 'item--pair', 'item--bad-pair', 'item--empty-pair',
    'misc--screen-no-state', 'misc--state-only', 'misc--number', 'misc--plain', 'misc--screen-array', 'misc--empty-text',
  ].sort();

  const r = await renderer.create({ viewport: { width: 400, height: 300 }, storybookDir: sb, workers: 2 });
  try {
    const all = await r.allStoryParams(ids);
    // UI-WEB-292: the same parameters as when each story is opened and its body read
    const opened = {};
    for (const id of ids) opened[id] = await r.storyParams(id);
    const different = ids.filter((id) => JSON.stringify(all[id]) !== JSON.stringify(opened[id]));
    eq('UI-WEB-292 the one call gives, for every story, the parameters that opening the story gives (a story with a default of its file, a file default that is an imported object, an array, a non-string, an empty text)', '', different.map((id) => `${id} ${JSON.stringify(all[id])} ${JSON.stringify(opened[id])}`).join('\n'));
    eq('UI-WEB-292 a story whose file gives the screen as a default and has its own state has both', '{"ds":null,"screen":"src/app/home","state":"empty"}', JSON.stringify(all['home--empty']));
    eq('UI-WEB-292 a story whose file takes the screen from an imported object has that screen', '{"ds":null,"screen":"src/app/home","state":"default"}', JSON.stringify(all['shared--default']));
    eq('UI-WEB-292 a story that overrides the screen of the file default has its own', '{"ds":null,"screen":"src/app/layouts/side","state":"default"}', JSON.stringify(all['main--moved']));
    eq('UI-WEB-292 a story with a ds and a screen reports both, as the attributes do', '{"ds":"DS-ITEM","screen":"src/app/home","state":"default"}', JSON.stringify(all['home--element']));
    eq('UI-WEB-292 the state of a combination (an array of names, with a ds) is the names joined by a comma', '{"ds":"DS-ITEM","screen":null,"state":"pressed,secondary"}', JSON.stringify(all['item--pair']));
    eq('UI-WEB-292 a state with no ds and no screen is no state', '{"ds":null,"screen":null,"state":null}', JSON.stringify(all['misc--state-only']));
    eq('UI-WEB-292 an array state of a screen story is no state (an array is read only with a ds)', '{"ds":null,"screen":"src/app/home","state":null}', JSON.stringify(all['misc--screen-array']));
    eq('UI-WEB-292 the ids are the ones asked for and nothing else', ids.join('|'), Object.keys(all).sort().join('|'));

    // UI-WEB-292: the call asks for the ids it is given (the engine passes the index of the build)
    const probe = await r.allStoryParams(['home--default']);
    eq('UI-WEB-292 a call for a part of the stories gives those', '["home--default"]', JSON.stringify(Object.keys(probe)));
    let hole = null;
    try { await r.allStoryParams(['home--default', 'gone--story']); } catch (e) { hole = e; }
    check('UI-WEB-292 UI-WEB-293 a story the preview gives nothing for is a failed call naming it, never a lookup with a hole', hole instanceof BrowserError && hole.message.includes('gone--story'), hole && hole.message);
  } finally {
    await r.close();
  }

  // UI-WEB-293: a preview without the call, and a call that fails, are errors that name the cause (the engine falls back and prints the line)
  for (const [label, dir, expected] of [['a preview with no extract call', noCall, 'has no extract call'], ['a call that fails', failing, 'a story file failed to load']]) {
    const x = await renderer.create({ viewport: { width: 400, height: 300 }, storybookDir: dir });
    try {
      let error = null;
      try { await x.allStoryParams(['home--default']); } catch (e) { error = e; }
      check(`UI-WEB-293 ${label} is a BrowserError naming the cause`, error instanceof BrowserError && error.message.includes(expected), error && error.message);
      // the slow lookup still works on the same build
      eq(`UI-WEB-293 ${label}: the story is still read by opening it`, '{"ds":null,"screen":"src/app/home","state":"default"}', JSON.stringify(await x.storyParams('home--default')));
    } finally {
      await x.close();
    }
  }

  // UI-WEB-297: a preview with no object falls back within 5 s after the load of its page, not after the 60 s of a story; a preview that has the
  // object but gets its store late (here after 7 s, beyond the 5 s) is not cut short.
  const noObject = path.join(root, 'no-object');
  put(noObject, 'iframe.html', page(''));
  const slow = path.join(root, 'slow');
  put(slow, 'iframe.html', page(PREVIEW.replace('}, 300);', '}, 7000);')));
  {
    const x = await renderer.create({ viewport: { width: 400, height: 300 }, storybookDir: noObject });
    try {
      let error = null;
      const started = Date.now();
      try { await x.allStoryParams(['home--default']); } catch (e) { error = e; }
      const took = Date.now() - started;
      check('UI-WEB-297 UI-WEB-293 a preview with no object is a BrowserError naming the absence of the object', error instanceof BrowserError && error.message.includes('has no object window.__STORYBOOK_PREVIEW__'), error && error.message);
      // 5 s of the wait plus the load and the launch of the page; the 60 s story bound is far above this
      check('UI-WEB-297 a preview with no object ends the call within the 5 s bound plus the load, not after 60 s', took >= 4500 && took <= 15000, `${took} ms`);
      process.stdout.write(`TIMING allStoryParams, preview with no object: ${took} ms\n`);
    } finally {
      await x.close();
    }
    const y = await renderer.create({ viewport: { width: 400, height: 300 }, storybookDir: slow });
    try {
      const started = Date.now();
      const got = await y.allStoryParams(['home--default']);
      const took = Date.now() - started;
      eq('UI-WEB-297 a preview that has the object and a slow store is not cut short: the call gives the parameters', '{"home--default":{"ds":null,"screen":"src/app/home","state":"default"}}', JSON.stringify(got));
      check('UI-WEB-297 the call waited for the slow store beyond the 5 s bound of the object', took >= 6500, `${took} ms`);
      process.stdout.write(`TIMING allStoryParams, preview with a store ready after 7 s: ${took} ms\n`);
    } finally {
      await y.close();
    }
  }

  // UI-WEB-294: the targets, for a generated Storybook of ~870 and of ~8700 stories (about a fiftieth of the story files hold state stories of
  // screens and layouts): the time of the one call, with the generated model. It measures the renderer and the engine side of the lookup (the
  // page, the transfer of the parameters, the validation), not the loading of the story files of a real build; that is in the MR description.
  for (const [count, limitMs] of [[870, 5000], [8700, 120000]]) {
    const entries = {};
    for (let i = 0; i < count; i++) {
      // six stories per story file; every fiftieth file holds state stories of a screen
      const file = Math.floor(i / 6);
      entries[`gen-${i}--default`] = file % 50 === 0 ? { screen: `src/app/screens/s${file}`, state: 'default' } : { ds: `DS-E${file}`, state: 'default' };
    }
    const generated = path.join(root, `generated-${count}`);
    put(generated, 'iframe.html', `<!doctype html><html><body><script>
var all = ${JSON.stringify(entries)};
window.__STORYBOOK_PREVIEW__ = { storyStoreValue: {}, extract: function () { var out = {}; Object.keys(all).forEach(function (k) { out[k] = { parameters: all[k] }; }); return Promise.resolve(out); } };
</script></body></html>`);
    const g = await renderer.create({ viewport: { width: 400, height: 300 }, storybookDir: generated, workers: 4 });
    try {
      const generatedIds = Object.keys(entries).sort();
      // A wall clock on a shared runner: the fastest of up to three calls is judged, so one stalled call is not a slow lookup.
      const times = [];
      let got;
      do {
        const started = Date.now();
        got = await g.allStoryParams(generatedIds);
        times.push(Date.now() - started);
      } while (times.length < 3 && Math.min(...times) > limitMs);
      const took = Math.min(...times);
      eq(`UI-WEB-294 the one call returns the parameters of every one of ${count} generated stories`, count, Object.keys(got).length);
      const screens = generatedIds.filter((id) => got[id].screen !== null).length;
      check(`UI-WEB-294 the generated storybook of ${count} stories has state stories of screens in about a fiftieth of its files`, screens > 0, String(screens));
      check(`UI-WEB-294 the one call takes at most ${limitMs} ms for ${count} stories`, took <= limitMs, `${times.join(', ')} ms`);
      process.stdout.write(`TIMING allStoryParams: ${times.join(', ')} ms for ${count} generated stories (${screens} screen stories)\n`);
    } finally {
      await g.close();
    }
  }

  finish('the real renderer, with a real Chromium on a synthetic Storybook, reads the ds, screen and state of every story in one call to the preview on one page and gets exactly what opening each story gets (a file default, an imported object, a combination, a non-string), fails with a named cause for a preview without the call, a failing call and a story it gives nothing for, and takes well under the targets on generated storybooks of 870 and 8700 stories');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
