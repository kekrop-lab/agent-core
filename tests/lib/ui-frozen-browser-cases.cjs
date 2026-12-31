// tests/lib/ui-frozen-browser-cases.cjs — a page that freezes after it has opened, in a real browser (facts UI-LAY-18 to UI-LAY-20,
// UI-WA-113, UI-RNA-60, UI-WEB-690, UI-WEB-691, UI-RN-78), for the accessibility scan and the screenshot compare of the web and of
// React Native. Every run is a process of its own that a case kills when it does not end by itself. Run by
// tests/ui-frozen-browser.test.sh.
//
// CI-only: without Playwright, its browser and @axe-core/playwright it prints a SKIP line and exits 0, unless the variable of the
// layer (UI_WEB_A11Y_REQUIRE_BROWSER, set by the CI job) is 1.

'use strict';

const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { eq, put } = require('./ui-assert.cjs');
const { WEB, RN, page, project, serveStatic, browserCases } = require('./ui-a11y-browser-harness.cjs');

const RENDERER = path.join(__dirname, 'short-limit-web-renderer.cjs');
const SCAN = path.join(__dirname, 'ui-frozen-scan-run.cjs');
// The limit of one call: far above what a healthy local call takes, so that no healthy page is called frozen on a loaded machine.
const CALL_MS = 6000;
// The longest a run of a case may take: every frozen state costs the limit twice, and a run that is still there hangs.
const RUN_MS = 100000;

// A main thread that never comes back, and one that comes back after a while.
const SPIN = 'function spin() { for (;;) {} } function busy(ms) { var end = Date.now() + ms; while (Date.now() < end) {} }';
const ON_TAB = (code) => `var tabbed = false; document.addEventListener('keydown', function () { if (tabbed) return; tabbed = true; ${code} });`;
// `compare` puts a style into a page when it settles it, which is after the waits of a story: the loop starts after them.
const ON_SETTLE = (code) => `new MutationObserver(function (records, seen) { if (document.querySelector('head style') === null) return; seen.disconnect(); ${code} }).observe(document.head, { childList: true });`;

// The browser processes of a run carry its environment, so what is left of them is found by a mark in it. Linux only; elsewhere null.
function leftBehind(mark) {
  if (process.platform !== 'linux') return null;
  const found = [];
  for (const pid of fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n))) {
    try {
      if (fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`UI_FROZEN_MARK=${mark}`)) found.push(Number(pid));
    } catch (_) { /* gone, or not ours */ }
  }
  return found;
}

function node(args, env) {
  return new Promise((resolve) => {
    const mark = `${process.pid}-${Math.random().toString(36).slice(2)}`;
    const child = cp.spawn(process.execPath, args, { env: Object.assign({}, process.env, env, { UI_FROZEN_MARK: mark }) });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
      // A busy page does not notice that its driver is gone, and would go on burning a core.
      for (const pid of leftBehind(mark) || []) { try { process.kill(pid, 'SIGKILL'); } catch (_) { /* gone */ } }
    }, RUN_MS);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('exit', (status) => {
      clearTimeout(timer);
      // A browser is given a moment to end after its driver did.
      setTimeout(() => resolve({ status, timedOut, stdout: stdout.trim(), stderr: stderr.trim(), left: leftBehind(mark) }), 1000);
    });
  });
}

// ---- the accessibility scan --------------------------------------------------------------------------------------------------

const story = (l, ds, state, script) => ({ ds, state, html: `<div ${l.rootAttr}="${ds}@1"><button type="button">Go</button></div>`, script });
const iframe = (l, stories) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sb</title></head><body>
<div id="storybook-root"></div>
<script>
${SPIN}
var S = ${JSON.stringify(stories)};
var s = S[new URLSearchParams(location.search).get('id')];
document.getElementById('storybook-root').innerHTML = s.html;
document.body.setAttribute('${l.bodyAttr}-ds', s.ds);
document.body.setAttribute('${l.bodyAttr}-state', s.state);
document.body.className = 'sb-show-main';
if (s.script) eval(s.script);
</script></body></html>
`;

const SCREEN = (script) => page('Screen', `<h1>Screen</h1><p><button type="button">Save</button></p>${script ? `<script>${SPIN} ${script}</script>` : ''}`);

async function scan(l, stories, screens) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-frozen-pages-'));
  for (const [id, s] of Object.entries(screens)) fs.writeFileSync(path.join(dir, `${id}.html`), SCREEN(s.script));
  const app = await serveStatic(dir);
  const { root, sb } = project(l, stories);
  put(sb, 'iframe.html', iframe(l, stories));
  const config = l === WEB ? '.claude/ui-web.json' : '.claude/ui-react-native.json';
  const list = Object.entries(screens).map(([id, s]) => (s.setup === undefined ? { id, path: `/${id}.html` } : { id, path: `/${id}.html`, setup: `${id}.setup.js` }));
  for (const [id, s] of Object.entries(screens)) if (s.setup !== undefined) put(root, `${id}.setup.js`, s.setup);
  put(root, config, Object.assign(JSON.parse(fs.readFileSync(path.join(root, config), 'utf8')), { screens: list }));
  put(root, 'elements.txt', 'DS-BTN\nDS-CARD\n');
  try {
    return await node([SCAN, l.layer, root, sb, String(CALL_MS)], { [l.urlVar]: app.url });
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function scanCases(l, name) {
  const stories = {
    'btn--default': story(l, 'DS-BTN', 'default', ON_TAB('busy(2500);')),
    'btn--hover': story(l, 'DS-BTN', 'hover', ON_TAB('setTimeout(spin, 0);')),
    'card--default': story(l, 'DS-CARD', 'default'),
  };
  const screens = {
    loaded: { script: ON_TAB('setTimeout(spin, 0);') },
    scripted: { setup: 'setTimeout(function () { for (;;) {} }, 0);' },
    well: {},
  };
  const r = await scan(l, stories, screens);
  eq(`UI-LAY-18 ${name}: a scan with frozen pages ends by itself`, false, r.timedOut);
  eq(`UI-WA-113 UI-RNA-60 UI-LAY-19 ${name}: each frozen state has one line, a busy page that answers is judged as usual`,
    'SCREEN-FAILED - screen loaded frozen\nSCREEN-FAILED - screen scripted frozen\nSTORY-FAILED src/btn/btn.tsx btn--hover frozen', r.stdout);
  eq(`UI-WA-8 ${name}: the run is red, with no line of a second attempt and no stack trace`, '1|', `${r.status}|${r.stderr}`);
  if (r.left !== null) eq(`UI-LAY-19 ${name}: no browser process is left behind`, '', r.left.join());
}

// ---- the screenshot compare ----------------------------------------------------------------------------------------------------

const HOVER = 'src/ui/base/controls/btn/design/samples/hover.sample.tsx';
const DEFAULT = 'src/ui/base/controls/btn/design/samples/default.sample.tsx';

const shown = (l, stories) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sb</title></head><body>
<div id="storybook-root"></div>
<script>
${SPIN}
var S = ${JSON.stringify(stories)};
var s = S[new URLSearchParams(location.search).get('id')];
document.getElementById('storybook-root').innerHTML = '<div ${l.rootAttr}="' + s.ds + '@1" style="width:40px;height:20px;background:#c00"></div>';
document.body.setAttribute('${l.bodyAttr}-ds', s.ds);
document.body.setAttribute('${l.bodyAttr}-state', s.state);
document.body.className = 'sb-show-main';
if (s.script) eval(s.script);
</script></body></html>
`;

async function compare(l, root, stories, samples) {
  const sb = path.join(root, 'storybook-static');
  const entries = {};
  for (const id of Object.keys(stories)) entries[id] = { type: 'story', id, name: id, title: id, importPath: './src/btn/btn.stories.tsx' };
  for (const [id, s] of Object.entries(samples)) entries[id] = { type: 'story', id, name: s.file, title: 'samples', importPath: './.ui-rn-samples/samples.stories.tsx' };
  put(sb, 'index.json', { v: 5, entries });
  put(sb, 'iframe.html', shown(l, Object.assign({}, stories, samples)));
  put(root, 'elements.txt', 'DS-BTN\n');
  const script = path.join(l.fx.repo, 'stack', l.layer, 'tooling', `${l.screenshots}.cjs`);
  return node([script, '--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'result'), '--renderer', RENDERER],
    { UI_RENDER_WORKERS: '2', UI_OPEN_LAYER: l.layer, UI_OPEN_LIMIT_MS: '20000', UI_OPEN_CALL_MS: String(CALL_MS) });
}

const state = (name, script) => ({ ds: 'DS-BTN', state: name, script });

async function compareCases() {
  const web = Object.assign({}, WEB, { screenshots: 'ui-web-screenshots' });
  const root = web.fx.project();
  // The sample of `hover` never finishes loading: its script does not return.
  put(root, 'src/ui/base/controls/btn/design/samples/hover.html', '<div data-ds="DS-BTN@1">x</div><script>for (;;) {}</script>');
  const w = await compare(web, root, { 'btn--default': state('default', ON_SETTLE('setTimeout(spin, 0);')), 'btn--hover': state('hover') }, {});
  eq('UI-LAY-18 web: a compare with frozen pages ends by itself', false, w.timedOut);
  eq('UI-WEB-690 UI-WEB-691 web: the frozen story and the frozen sample are named, the rest is compared',
    'MISSING-BASELINE DS-BTN default\nSAMPLE-FAILED src/ui/base/controls/btn/design/samples/hover.html DS-BTN hover frozen\nSTORY-FAILED src/btn/btn.tsx btn--default frozen', w.stdout);
  eq('UI-WEB-690 web: the run is red, without a stack trace', '1|', `${w.status}|${w.stderr}`);
  if (w.left !== null) eq('UI-LAY-19 web: no browser process is left behind', '', w.left.join());

  const rnl = Object.assign({}, RN, { screenshots: 'ui-rn-screenshots' });
  const rn = await compare(rnl, rnl.fx.project(), { 'btn--default': state('default') },
    { 'sample--btn-default': Object.assign({ file: DEFAULT }, state('default')), 'sample--btn-hover': Object.assign({ file: HOVER }, state('hover', ON_SETTLE('setTimeout(spin, 0);'))) });
  eq('UI-RN-78 a sample story that freezes is named by its file, the rest is compared', `MISSING-BASELINE DS-BTN default\nSTORY-FAILED ${HOVER} sample--btn-hover frozen`, rn.stdout);
  eq('UI-RN-78 the run is red', '1|false', `${rn.status}|${rn.timedOut}`);
  if (rn.left !== null) eq('UI-LAY-19 React Native: no browser process is left behind', '', rn.left.join());
}

browserCases(WEB, async () => {
  await scanCases(WEB, 'web');
  await scanCases(RN, 'React Native');
  await compareCases();
}, 'UI-LAY-18, UI-LAY-19, UI-WA-113, UI-RNA-60, UI-WEB-690, UI-WEB-691, UI-RN-78 in a real browser');
