// tests/lib/ui-story-play-failure-browser-cases.cjs — the cases of tests/ui-story-play-failure-browser.test.sh (facts UI-WEB-303, UI-WA-56,
// UI-RN-75): the REAL screenshot renderers of stack/ui-web and stack/ui-react-native and the REAL accessibility gate of stack/ui-react-native
// (its story scan is the shared core of stack/ui), each with a REAL Chromium on a synthetic static page that stands for a built Storybook.
// The page reproduces what Storybook 10.6.5 does when `play` throws: the render goes through a short `errored` phase (or none the poll can
// see) to `finished`, shows no error display, and the preview channel (`window.__STORYBOOK_ADDONS_CHANNEL__`) keeps the arguments of the
// last event of each type, `last('playFunctionThrewException')` or `last('unhandledErrorsWhilePlaying')`. The story id picks the sequence.
// The bound of the renderers is passed large (no case ends by it).
//
// CI-only: it needs Playwright, its Chromium and @axe-core/playwright (the job tests-playwright installs them). Without them it prints a
// SKIP line and exits 0, unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job), where their absence is a failure. Node core only apart
// from those packages.

'use strict';

const path = require('path');
const cp = require('child_process');
const { eq, check, put, finish, reached } = require('./ui-assert.cjs');
const fs = require('fs');
const fx = require('./ui-rn-fixture.cjs');

const REPO = fx.repo;
const png = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const browserLib = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const webRenderer = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));
const rnRenderer = require(path.join(REPO, 'stack', 'ui-react-native', 'tooling', 'ui-rn-renderer.cjs'));
const GATE = path.join(REPO, 'stack', 'ui-react-native', 'tooling', 'ui-rn-a11y.cjs');

// The Storybook version the sequence of the page below was read from (the render of a story in its preview runtime).
const READ_FROM = '10.6.5';

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// The bound of the story wait is large on purpose: no case here ends by it. A refusal that comes by the bound instead of at once has the message of
// the bound, which the cases tell from the generic refusal, so a slow machine cannot turn a pass into a failure, only a real hang into one.
const BOUND_MS = 20000;

// The gate as a child process; a run that has not ended in `limitMs` is killed, so a gate that hangs fails its case.
function gate(args, env, limitMs) {
  return new Promise((resolve) => {
    const child = cp.spawn(process.execPath, [GATE, ...args], { env: Object.assign({}, process.env, env || {}) });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); }, limitMs);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }); });
  });
}

// One page for both layers: it carries the root attributes of each. The story ids, and what the preview does after the page marked itself shown:
//  play--throws            `errored` for 3 ms with the event stored, then `finished` (the poll normally sees only `finished`)
//  play--throws-finished   `finished` at load with the event stored: no `errored` phase is ever visible
//  play--throws-multiline  the same, with a message of two lines
//  play--throws-no-message the same, a payload with a name and no message
//  play--throws-separators the same, a message whose breaks are a lone carriage return and the line separator U+2028, none of them a line feed
//  play--unhandled         `finished` with `unhandledErrorsWhilePlaying`, an array of errors
//  play--ok                `finished`, a channel that stored no failure
//  play--report-failed     `finished`, `storyFinished` with status "error" (a reporter of an addon failed), no failure event
//  play--no-channel        `finished`, no channel at all, and one whose events are an error: the page has nothing to read
//  play--channel-no-last   `finished`, a channel with no `last`
//  play--channel-last-throws `finished`, a channel whose `last` throws
//  play--errored-late-event  `errored` at load with no event, which comes 130 ms after the wait first looked at the phase (over two polls), then `finished`
//  play--errored-no-event    `errored` for good, no event ever (a render that failed)
//  play--errored-then-finished-{no-channel,last-throws,no-event} `errored` until 130 ms after the wait first looked at it (over two polls), then `finished` with no readable event
//  play--errored-then-no-phase `errored` until 130 ms after the wait first looked at it, then `currentRender` is gone
//  play--errordisplay-finished the error display is shown, phase `finished`, no event
//  play--errordisplay-late-event the error display is shown, phase `errored`, the event comes 130 ms after the first look: refused at once, without the line
//  play--playing-then-throws `playing` until 130 ms after the wait first looked at it, then the event and `finished` (a non-terminal phase keeps waiting)
//  play--unhandled-single, play--throws-string, play--throws-blank-first-line, play--throws-empty-object, play--both-events: the payload shapes
//  play--no-preview, play--phase-not-string, play--event-not-array: nothing to judge, captured as before
//  play--errored-then-finished-event-after the same, the event stored only when the phase goes on to `finished`
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sb</title><style>
body { margin: 0; }
</style></head><body>
<div id="storybook-root"></div>
<script>
var id = new URLSearchParams(location.search).get('id');
var body = document.body, container = document.getElementById('storybook-root');
body.setAttribute('data-ui-web-ds', 'DS-BTN'); body.setAttribute('data-ui-web-state', 'default');
body.setAttribute('data-ui-rn-ds', 'DS-BTN'); body.setAttribute('data-ui-rn-state', 'default'); body.className = 'sb-show-main';
container.innerHTML = '<div data-ds="DS-BTN@1" data-testid="DS-BTN@1" style="position:absolute;left:20px;top:40px;width:24px;height:24px;background:rgb(0,255,0)"><div role="button" tabindex="0" aria-label="Go" style="width:24px;height:24px"></div></div>';
// The channel of Storybook keeps the arguments of the last event of each type.
function channel() {
  var data = {};
  return { data: data, emit: function (type) { data[type] = Array.prototype.slice.call(arguments, 1); }, last: function (type) { return data[type]; } };
}
function preview(phase) { window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: phase } }; }
// A preview whose phase moves on only after the wait has LOOKED at it: the first read of phase starts a timer of 130 ms (a little over two
// 50 ms polls), and leave(set) then changes the page. The page clock does not decide, so a wait that starts late on a slow machine still sees
// the first phase, and a case that depends on it being seen (or on an event coming late) cannot pass by accident.
function watched(first, leave) {
  var current = first, seen = false, render = {};
  Object.defineProperty(render, 'phase', {
    get: function () { if (!seen) { seen = true; setTimeout(function () { leave(function (p) { current = p; }); }, 130); } return current; },
    set: function (p) { current = p; },
  });
  window.__STORYBOOK_PREVIEW__ = { currentRender: render };
}
function phase(p) { window.__STORYBOOK_PREVIEW__.currentRender.phase = p; }
function boom(message) { return { name: 'Error', message: message, stack: 'Error: ' + message + '\\n    at play (story.js:1:1)' }; }
if (id === 'play--throws') {
  var ch = window.__STORYBOOK_ADDONS_CHANNEL__ = channel();
  preview('playing');
  setTimeout(function () {
    phase('errored'); ch.emit('playFunctionThrewException', boom('Expected the button to be disabled'));
    setTimeout(function () { phase('completing'); phase('completed'); phase('afterEach'); phase('finished'); }, 3);
  }, 5);
} else if (id === 'play--throws-finished') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel(); window.__STORYBOOK_ADDONS_CHANNEL__.emit('playFunctionThrewException', boom('Expected the button to be disabled'));
  preview('finished');
} else if (id === 'play--throws-multiline') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel(); window.__STORYBOOK_ADDONS_CHANNEL__.emit('playFunctionThrewException', boom('Expected the button to be disabled\\nReceived: enabled'));
  preview('finished');
} else if (id === 'play--throws-separators') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel(); window.__STORYBOOK_ADDONS_CHANNEL__.emit('playFunctionThrewException', boom('\\r\\rFirst line\\u2028Second line\\rThird'));
  preview('finished');
} else if (id === 'play--throws-no-message') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel(); window.__STORYBOOK_ADDONS_CHANNEL__.emit('playFunctionThrewException', { name: 'RangeError' });
  preview('finished');
} else if (id === 'play--unhandled') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel(); window.__STORYBOOK_ADDONS_CHANNEL__.emit('unhandledErrorsWhilePlaying', [boom('Request failed in the background'), boom('A second error')]);
  preview('finished');
} else if (id === 'play--ok') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel(); window.__STORYBOOK_ADDONS_CHANNEL__.emit('storyRendered', 'play--ok');
  preview('finished');
} else if (id === 'play--report-failed') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel(); window.__STORYBOOK_ADDONS_CHANNEL__.emit('storyFinished', { storyId: 'play--report-failed', status: 'error', reporters: [] });
  preview('finished');
} else if (id === 'play--no-channel') {
  preview('finished');
} else if (id === 'play--channel-last-throws') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = { last: function () { throw new Error('channel closed'); } };
  preview('finished');
} else if (id === 'play--errored-late-event') {
  var late = window.__STORYBOOK_ADDONS_CHANNEL__ = channel();
  watched('errored', function (set) { late.emit('playFunctionThrewException', boom('Expected the button to be disabled')); set('finished'); });
} else if (id.indexOf('play--errored-then-finished-') === 0) {
  var kind = id.slice('play--errored-then-finished-'.length);
  var then = null;
  if (kind === 'last-throws') window.__STORYBOOK_ADDONS_CHANNEL__ = { last: function () { throw new Error('channel closed'); } };
  else if (kind === 'no-event') window.__STORYBOOK_ADDONS_CHANNEL__ = channel();
  else if (kind === 'event-after') then = window.__STORYBOOK_ADDONS_CHANNEL__ = channel();
  watched('errored', function (set) { if (then) then.emit('playFunctionThrewException', boom('Expected the button to be disabled')); set('finished'); });
} else if (id === 'play--errored-then-no-phase') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel();
  watched('errored', function () { window.__STORYBOOK_PREVIEW__ = {}; });
} else if (id === 'play--errordisplay-finished') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel();
  body.classList.add('sb-show-errordisplay');
  preview('finished');
} else if (id === 'play--errordisplay-late-event') {
  var shown = window.__STORYBOOK_ADDONS_CHANNEL__ = channel();
  body.classList.add('sb-show-errordisplay');
  watched('errored', function (set) { shown.emit('playFunctionThrewException', boom('Expected the button to be disabled')); set('finished'); });
} else if (id === 'play--playing-then-throws') {
  var slow = window.__STORYBOOK_ADDONS_CHANNEL__ = channel();
  watched('playing', function (set) { slow.emit('playFunctionThrewException', boom('Expected the button to be disabled')); set('finished'); });
} else if (id === 'play--unhandled-single') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel(); window.__STORYBOOK_ADDONS_CHANNEL__.emit('unhandledErrorsWhilePlaying', boom('Single payload'));
  preview('finished');
} else if (id === 'play--throws-string') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel(); window.__STORYBOOK_ADDONS_CHANNEL__.emit('playFunctionThrewException', 'Plain string failure');
  preview('finished');
} else if (id === 'play--throws-blank-first-line') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel(); window.__STORYBOOK_ADDONS_CHANNEL__.emit('playFunctionThrewException', boom('\\n  Real line\\nmore'));
  preview('finished');
} else if (id === 'play--throws-empty-object') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel(); window.__STORYBOOK_ADDONS_CHANNEL__.emit('playFunctionThrewException', {});
  preview('finished');
} else if (id === 'play--both-events') {
  var both = window.__STORYBOOK_ADDONS_CHANNEL__ = channel();
  both.emit('unhandledErrorsWhilePlaying', [boom('From unhandled')]); both.emit('playFunctionThrewException', boom('From the thrown'));
  preview('finished');
} else if (id === 'play--no-preview') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel();
} else if (id === 'play--phase-not-string') {
  window.__STORYBOOK_PREVIEW__ = { currentRender: { phase: 5 } };
} else if (id === 'play--event-not-array') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = { last: function () { return 'not an array'; } };
  preview('finished');
} else if (id === 'play--errored-no-event') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = channel();
  preview('errored');
} else if (id === 'play--channel-no-last') {
  window.__STORYBOOK_ADDONS_CHANNEL__ = { emit: function () {} };
  preview('finished');
}
</script></body></html>
`;

async function main() {
  const playwright = available('playwright');
  const axe = available('@axe-core/playwright');
  let launchable = false;
  if (playwright !== null && axe !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-WEB-303 the CI job has Playwright, its browser and @axe-core/playwright]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui story play-failure cases need Playwright, its Chromium and @axe-core/playwright (CI-only: the tests-playwright job)\n');
    // A skip is a deliberate end without the summary: lift the guard.
    reached();
    return;
  }

  // ---- the pin: the sequence of the page was read from one Storybook version; a new version needs it checked again
  for (const layer of ['ui-web', 'ui-react-native']) {
    const readme = fs.readFileSync(path.join(REPO, 'stack', layer, 'README.md'), 'utf8');
    const found = /^\|\s*Storybook\s*\|\s*(\S+)\s*\|/m.exec(readme);
    const version = found === null ? null : found[1];
    check(`UI-WEB-303 UI-WA-56 UI-RN-75 the Storybook version of stack/${layer}/README.md (${version}) is the one the play-failure sequence of this test was read from (${READ_FROM}); `
      + 'when it differs, check the sequence (the phases, the channel with `last`, the events `playFunctionThrewException` and `unhandledErrorsWhilePlaying`) against the new version, then move the pin READ_FROM in tests/lib/ui-story-play-failure-browser-cases.cjs',
    version === READ_FROM, `README names ${version}`);
  }

  const root = fx.project();
  const sb = path.join(root, 'storybook-static');
  const IDS = ['play--throws', 'play--throws-finished', 'play--throws-multiline', 'play--throws-separators', 'play--throws-no-message', 'play--unhandled', 'play--ok', 'play--report-failed', 'play--no-channel', 'play--channel-no-last', 'play--channel-last-throws', 'play--errored-late-event', 'play--errored-no-event', 'play--errored-then-finished-no-channel', 'play--errored-then-finished-last-throws', 'play--errored-then-finished-no-event', 'play--errored-then-finished-event-after', 'play--errored-then-no-phase', 'play--errordisplay-finished', 'play--errordisplay-late-event', 'play--playing-then-throws', 'play--unhandled-single', 'play--throws-string', 'play--throws-blank-first-line', 'play--throws-empty-object', 'play--both-events', 'play--no-preview', 'play--phase-not-string', 'play--event-not-array'];
  const indexOf = (ids) => {
    const index = { v: 5, entries: {} };
    for (const sid of ids) index.entries[sid] = { type: 'story', id: sid, name: sid, title: sid, importPath: './src/btn/btn.stories.tsx' };
    return index;
  };
  put(sb, 'index.json', indexOf(IDS));
  put(sb, 'iframe.html', PAGE);

  // The pixel inside the 24x24 box at (20, 40): ui-web adds an 8 px outset to the shot, ui-react-native shoots the box itself.
  const pixel = (res, at) => {
    if (res.png === null) return null;
    const d = png.decode(res.png);
    const ch = d.colorType === 6 ? 4 : 3;
    return Array.from(d.rows[at].subarray(at * ch, at * ch + 3)).join(',');
  };
  const failure = async (r, storyId) => {
    try { return { error: null, res: await r.story(storyId) }; } catch (e) { return { error: e }; }
  };
  const REFUSED = [
    ['play--throws', 'Expected the button to be disabled'],
    ['play--throws-finished', 'Expected the button to be disabled'],
    ['play--throws-multiline', 'Expected the button to be disabled'],
    ['play--throws-separators', 'First line'],
    ['play--throws-no-message', 'RangeError'],
    ['play--unhandled', 'Request failed in the background'],
    ['play--errored-late-event', 'Expected the button to be disabled'],
    ['play--errored-then-finished-event-after', 'Expected the button to be disabled'],
    ['play--playing-then-throws', 'Expected the button to be disabled'],
    ['play--unhandled-single', 'Single payload'],
    ['play--throws-string', 'Plain string failure'],
    ['play--throws-blank-first-line', 'Real line'],
    ['play--throws-empty-object', 'an error with no message'],
    ['play--both-events', 'From the thrown'],
  ];
  // Refused with the generic message: errored for good, or errored for a while and then finished with no readable event.
  // The gate runs the same evaluation as the renderers (one browser start per story is slow), so it takes the stories of the sequence and not
  // every payload shape and every page with nothing to judge.
  const RENDERER_ONLY = ['play--unhandled-single', 'play--throws-string', 'play--throws-blank-first-line', 'play--throws-empty-object', 'play--both-events', 'play--playing-then-throws', 'play--throws-multiline', 'play--throws-separators'];
  const NO_LINE = ['play--errored-no-event', 'play--errored-then-finished-no-channel', 'play--errored-then-finished-last-throws', 'play--errored-then-finished-no-event', 'play--errored-then-no-phase'];

  const layers = [
    { fact: 'UI-WEB-303', label: 'ui-web', at: 16, make: () => webRenderer.create({ viewport: { width: 200, height: 100 }, storybookDir: sb, storyTimeoutMs: BOUND_MS }) },
    { fact: 'UI-RN-75', label: 'ui-react-native', at: 12, make: () => rnRenderer.create({ viewport: { width: 200, height: 100 }, storybookDir: sb, root, storyTimeoutMs: BOUND_MS }) },
  ];
  for (const layer of layers) {
    const r = await layer.make();
    try {
      for (const [sid, line] of REFUSED) {
        const got = await failure(r, sid);
        const message = got.error && got.error.message;
        check(`${layer.fact} the ${layer.label} renderer refuses a story whose play function threw (${sid}): a browser error that names the story and the first line of the error, never a capture`,
          got.error instanceof browserLib.BrowserError && message === `the story ${sid} failed to render or its play function threw: ${line}`, message === undefined ? 'a capture was returned' : message);
      }
      for (const sid of NO_LINE) {
        const got = await failure(r, sid);
        const message = got.error && got.error.message;
        check(`${layer.fact} the ${layer.label} renderer refuses a story seen in the errored phase with no readable event (${sid}) with the generic message, not the message of the bound that names the story`,
          got.error instanceof browserLib.BrowserError && message === `the story ${sid} failed to render or its play function threw`, message === undefined ? 'a capture was returned' : message);
      }
      for (const sid of ['play--ok', 'play--report-failed', 'play--no-channel', 'play--channel-no-last', 'play--channel-last-throws', 'play--no-preview', 'play--phase-not-string', 'play--event-not-array']) {
        const got = await failure(r, sid);
        eq(`${layer.fact} the ${layer.label} renderer captures ${sid}, a story whose play function did not throw`, '0,255,0', got.error ? `error: ${got.error.message}` : pixel(got.res, layer.at));
      }
    } finally {
      await r.close();
    }
  }

  // ---- the error display: the callers look for it once, right after the mount, so a display that comes later is the wait's own to refuse.
  // The wait is called directly here, on a page that shows it at load.
  {
    const staticServer = await browserLib.serveStatic(sb);
    const browser = await browserLib.launch();
    try {
      for (const sid of ['play--errordisplay-finished', 'play--errordisplay-late-event']) {
        const context = await browserLib.newContext(browser, { width: 200, height: 100 });
        const page = await context.newPage();
        let message = 'accepted';
        try {
          await page.goto(`${staticServer.url}/iframe.html?id=${sid}&viewMode=story`);
          await browserLib.waitForStoryRendered(page, sid, { storyTimeoutMs: BOUND_MS });
        } catch (e) { message = e.message; }
        eq(`UI-WEB-303 UI-WA-56 UI-RN-75 a story with the error display (${sid}) is refused at once with the generic message, without waiting for an event`,
          `the story ${sid} failed to render or its play function threw`, message);
        await context.close();
      }
    } finally {
      await browser.close();
      await staticServer.close();
    }
  }

  // ---- the story scan of the gate (UI-WA-56): one story per run, so the run is its verdict
  const pages = path.join(root, 'screens');
  put(pages, 'clean.html', '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Clean</title></head><body><main><h1>Clean</h1><p><button type="button">Save</button></p></main></body></html>\n');
  const server = await browserLib.serveStatic(pages);
  try {
    put(root, '.claude/ui-react-native.json', { screens: [{ id: 'clean', path: '/clean.html' }] });
    put(root, 'btn.txt', 'DS-BTN\n');
    put(root, 'src/ui/base/controls/btn/design/btn.json', Object.assign(JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8')), {
      states: [{ name: 'default', sample: 'src/ui/base/controls/btn/design/samples/default.sample.tsx' }],
    }));
    let n = 0;
    const scan = (storyId) => {
      put(sb, 'index.json', indexOf([storyId]));
      n += 1;
      return gate(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, `out-play-${n}`)], { UI_RN_APP_URL: server.url }, 120000);
    };
    for (const [sid, line] of REFUSED.filter(([sid]) => !RENDERER_ONLY.includes(sid))) {
      const res = await scan(sid);
      eq(`UI-WA-56 the accessibility gate fails a run whose story's play function threw (${sid}): exit`, 1, res.status);
      eq(`UI-WA-56 the accessibility gate names the story and the first line of the error on standard error (${sid}), with no OK line`,
        `ui-rn-a11y: the story ${sid} failed to render or its play function threw: ${line}`, res.stderr.trim() + (/OK/.test(res.stdout) ? ' [OK on stdout]' : ''));
    }
    for (const sid of NO_LINE) {
      const res = await scan(sid);
      eq(`UI-WA-56 the accessibility gate fails a story seen in the errored phase with no readable event (${sid}): the generic message`, `ui-rn-a11y: the story ${sid} failed to render or its play function threw`, res.status === 1 ? res.stderr.trim() : `exit ${res.status}`);
    }
    for (const sid of ['play--ok', 'play--report-failed', 'play--no-channel', 'play--channel-no-last', 'play--channel-last-throws']) {
      const res = await scan(sid);
      check(`UI-WA-56 the accessibility gate scans ${sid}, a story whose play function did not throw`, res.status === 0 && res.stdout.trim() === 'ui-rn-a11y: OK (2 states)', res.stdout + res.stderr);
    }
  } finally {
    await server.close();
  }

  finish('the real renderers of ui-web and ui-react-native and the real accessibility gate, with a real Chromium, refuse a story whose play function threw (a thrown error or unhandled errors, whatever phase the render ended in) and name the story and the first line of the error, and still take a story with no failure, a failed report only, no channel, or a channel with no `last`');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
