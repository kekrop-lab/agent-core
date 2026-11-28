// tests/lib/ui-rn-renderer-cases.cjs — the cases of tests/ui-rn-renderer.test.sh (facts UI-RN-19, UI-RN-47): the REAL
// renderer of stack/ui-react-native (tooling/ui-rn-renderer.cjs, through the shared browser driver of stack/ui) run with
// a REAL Chromium on a synthetic static page that stands for a built Storybook: its index.json, a sample story, a state
// story, a story without parameters and a story that failed to render. No fake of Playwright is involved.
//
// What this does not cover (UI-RN-47): the Storybook build with the `react-native` -> `react-native-web` alias and the
// preview template are not built here, so their first real run is the consumer's.
//
// CI-only: it needs Playwright and its browser (the Playwright image of the README table). Without them it prints a SKIP
// line and exits 0, unless UI_RN_RENDERER_REQUIRE_BROWSER=1 (set by the CI job), where their absence is a failure.
// Node core only apart from Playwright.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish, reached } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const png = require(path.join(repo, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const { BrowserError } = require(path.join(repo, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const renderer = require(path.join(repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-renderer.cjs'));

function playwrightAvailable() {
  for (const attempt of [() => require('playwright'), () => require(require.resolve('playwright', { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

async function main() {
  const playwright = playwrightAvailable();
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_RN_RENDERER_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-RN-47 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-rn-renderer cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    // A skip is a deliberate end without the summary: lift the guard.
    reached();
    return;
  }

  // The synthetic Storybook: one iframe.html that renders the story named by ?id=, as the real one does.
  const root = tmp('ui-rn-renderer');
  const sb = path.join(root, 'storybook-static');
  const SAMPLE = 'src/ui/base/controls/btn/design/samples/default.sample.tsx';
  put(root, SAMPLE, 'export default () => null;\n');
  put(sb, 'index.json', {
    v: 5,
    entries: {
      'ui-rn-samples--sample0': { type: 'story', id: 'ui-rn-samples--sample0', name: SAMPLE, importPath: './.ui-rn-samples/samples.stories.tsx' },
      'other--sample': { type: 'story', id: 'other--sample', name: SAMPLE, importPath: './src/other.stories.tsx' },
      'btn--default': { type: 'story', id: 'btn--default', name: 'Default', importPath: './src/btn/btn.stories.tsx' },
      'btn--plain': { type: 'story', id: 'btn--plain', name: 'Plain', importPath: './src/btn/btn.stories.tsx' },
      'btn--broken': { type: 'story', id: 'btn--broken', name: 'Broken', importPath: './src/btn/btn.stories.tsx' },
    },
  });
  put(sb, 'iframe.html', `<!doctype html><html><head><meta charset="utf-8"><style>
body { margin: 0; }
#toggle { position: fixed; z-index: 10; left: 0; top: 0; width: 100px; height: 80px; background: rgb(0, 0, 255); }
.box { position: absolute; left: 20px; top: 40px; width: 40px; height: 20px; }
</style></head><body>
<button id="toggle" data-pseudo-skip="">toggle</button>
<script>
var id = new URLSearchParams(location.search).get('id');
var body = document.body;
function box(testid, color) {
  var d = document.createElement('div');
  d.className = 'box';
  d.setAttribute('data-testid', testid);
  d.style.background = color;
  body.appendChild(d);
}
if (id === 'ui-rn-samples--sample0') { box('DS-BTNX', 'rgb(0, 0, 0)'); box('DS-BTN@1', 'rgb(255, 0, 0)'); body.className = 'sb-show-main'; }
else if (id === 'other--sample') { box('DS-BTN', 'rgb(1, 2, 3)'); body.className = 'sb-show-main'; }
else if (id === 'btn--default') { body.setAttribute('data-ui-rn-ds', 'DS-BTN'); body.setAttribute('data-ui-rn-state', 'default'); box('DS-BTN', 'rgb(0, 255, 0)'); body.className = 'sb-show-main'; }
else if (id === 'btn--plain') { box('DS-BTN', 'rgb(9, 9, 9)'); body.className = 'sb-show-main'; }
else if (id === 'btn--broken') { body.className = 'sb-show-errordisplay'; }
</script></body></html>
`);

  const r = await renderer.create({ viewport: { width: 200, height: 100 }, storybookDir: sb, root });
  const pixel = (buf) => { const d = png.decode(buf); return { size: `${d.width}x${d.height}`, rgb: Array.from(d.rows[0].subarray(0, 3)).join(',') }; };
  try {
    // UI-RN-19: the sample is found by its repository path inside the generated stories file, then captured by testID
    const sample = await r.sample(path.join(root, ...SAMPLE.split('/')), 'DS-BTN');
    check('UI-RN-19 a sample renders to a PNG', Buffer.isBuffer(sample));
    eq('UI-RN-19 the capture is the bounding box of the first element whose data-testid is <ID>@<version>, not of DS-BTNX before it', '40x20 255,0,0', `${pixel(sample).size} ${pixel(sample).rgb}`);
    eq('UI-RN-19 the pseudo-locale toggle is hidden: it does not land in the image though it covers the corner of the page', '255,0,0', pixel(sample).rgb);
    eq('UI-RN-19 a sample page without an element of the ID is null (NO-ROOT)', null, await r.sample(path.join(root, ...SAMPLE.split('/')), 'DS-NONE'));
    eq('UI-RN-19 the story of another file with the same name is not the sample\'s', '40x20 255,0,0', `${pixel(sample).size} ${pixel(sample).rgb}`);
    let error = null;
    try { await r.sample(path.join(root, 'design/samples/none.sample.tsx'), 'DS-BTN'); } catch (e) { error = e; }
    check('UI-RN-19 a sample with no generated story is a BrowserError telling to run ui-rn-samples.cjs', error instanceof BrowserError && error.message.includes('ui-rn-samples.cjs'), error && error.message);

    // UI-RN-15, UI-RN-19: a state story carries ds and state through the body attributes of the preview decorator
    const story = await r.story('btn--default');
    eq('UI-RN-15 a state story gives its ds and state', 'DS-BTN default', `${story.ds} ${story.state}`);
    eq('UI-RN-19 and the capture of the element tagged with its ds', '40x20 0,255,0', `${pixel(story.png).size} ${pixel(story.png).rgb}`);
    const plain = await r.story('btn--plain');
    eq('UI-RN-15 a story without the parameters is not a state story: no ds, no state, no image', 'null null null', `${plain.ds} ${plain.state} ${plain.png}`);

    // a story that failed to render is an error of the run, not an empty image
    error = null;
    try { await r.story('btn--broken'); } catch (e) { error = e; }
    check('UI-RN-19 a story that failed to render is a BrowserError naming it', error instanceof BrowserError && error.message.includes('btn--broken'), error && error.message);
  } finally {
    await r.close();
  }

  const lib = require(path.join(repo, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
  check('UI-RN-47 the shared browser driver exports the launch function the renderer uses', typeof lib.launch === 'function' && typeof lib.shootRoot === 'function');
  const src = fs.readFileSync(path.join(repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-renderer.cjs'), 'utf8');
  check('UI-RN-47 the renderer under test is the one the screenshot script loads by default', fs.readFileSync(path.join(repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-screenshots.cjs'), 'utf8').includes("require('./ui-rn-renderer.cjs')") && src.includes('sampleStoryId'));

  finish('the real react-native-web renderer, with a real Chromium on a synthetic static Storybook, finds a sample by name inside the generated stories file and captures the first element tagged data-testid <ID> or <ID>@<version> with the pseudo-locale toggle hidden, reads ds and state from a state story, returns nothing for a story without parameters, and raises a BrowserError for a missing sample story and for a story that failed to render');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
