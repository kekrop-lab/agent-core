// tests/lib/ui-rn-a11y-browser-cases.cjs — the cases of tests/ui-rn-a11y-browser.test.sh (facts UI-RNA-11 to UI-RNA-14, UI-RNA-17,
// UI-RNA-18, UI-RNA-19): the REAL accessibility gate of stack/ui-react-native (tooling/ui-rn-a11y.cjs) with a REAL Chromium,
// axe-core and @axe-core/playwright, on pages the test serves itself: the self-test, and `scan` over a synthetic static page
// that stands for a built Storybook, whose stories are written the way react-native-web renders a component (a `testID` as
// `data-testid`, `accessibilityRole` as `role`, `accessibilityLabel` as `aria-label`, a `Pressable` as an element with
// `tabindex="0"`), and over served screens. No fake of Playwright or of axe is involved. The Storybook build itself is not run
// here (the markup shape was checked once against react-native-web 0.21.4, Task #1006).
//
// CI-only: it needs Playwright, its browser and @axe-core/playwright (the job tests-playwright installs them at the versions of
// the README table of the layer). Without them it prints a SKIP line and exits 0, unless UI_RN_A11Y_REQUIRE_BROWSER=1 (set by
// the CI job), where their absence is a failure. Node core only apart from those packages.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-rn-fixture.cjs');

const SCRIPT = path.join(fx.repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-a11y.cjs');
const { serveStatic } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

function node(args, env) {
  return new Promise((resolve) => {
    const child = cp.spawn(process.execPath, [SCRIPT, ...args], { env: Object.assign({}, process.env, env || {}) });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

const page = (title, body, style) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{font:16px sans-serif;margin:24px}button,input{font:inherit;padding:6px 12px}${style || ''}</style></head><body>\n${body}\n</body></html>\n`;

const SCREEN_PAGES = {
  // Tab moves between the two buttons of the dialog for good, until Escape closes the dialog, the last thing on the page: a dialog
  // that closes on Escape is no trap (UI-RNA-14).
  'dialog.html': page('Dialog', `<button id="open" type="button">Open</button>
<div id="dlg"><button id="a" type="button">One</button> <button id="b" type="button">Two</button></div>
<script>
var a = document.getElementById('a'), b = document.getElementById('b'), dlg = document.getElementById('dlg');
a.addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); b.focus(); } });
b.addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); a.focus(); } });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { dlg.hidden = true; document.getElementById('open').focus(); } });
</script>`),
  // One radio group: Tab reaches one radio button, the others count as reached (UI-RNA-14).
  'radio.html': page('Radio', `<fieldset><legend>Size</legend>
<label><input type="radio" name="size" value="s"> Small</label>
<label><input type="radio" name="size" value="m"> Medium</label>
<label><input type="radio" name="size" value="l"> Large</label></fieldset>
<p><button type="button">Done</button></p>`),
  // Nothing here is demanded of the walk (UI-RNA-14): disabled, aria-disabled elements are skipped by the finding, a negative tabindex,
  // an inert subtree and a hidden element are not interactive.
  'skipped.html': page('Skipped', `<button type="button" disabled>Disabled</button>
<button type="button" tabindex="-1">Not in the tab order</button>
<div inert><button type="button">Inert</button></div>
<button type="button" style="display:none">Hidden</button>
<p><button type="button">Reachable</button></p>`),
  // The first button has no focus style and sits below the fold: the capture region must follow the scrolled element (UI-RNA-14).
  'scroll.html': page('Scrolled', `<div style="height:2400px">spacer</div>
<button id="nostyle" type="button">No focus style</button>
<button id="styled" type="button">Styled</button>`, '#nostyle:focus,#nostyle:focus-visible{outline:none}'),
  // More than 200 tab stops: the walk is cut off at its cap, which is no trap and leaves no element unreachable (UI-RNA-14, UI-RNA-14).
  'long.html': page('Long', '<h1>Long</h1>' + Array.from({ length: 250 }, (_, i) => `<button type="button">Item ${i}</button>`).join('\n')),
  // A request to another host is aborted and recorded, and the page is still checked (UI-RNA-18).
  'ext.html': page('External', '<h1>External</h1><script src="http://example.invalid/lib.js"></script><p><button type="button">Save</button></p>'),
  'clean.html': page('Clean', '<h1>Clean</h1><p><button type="button">Save</button></p>'),
};

async function main() {
  const playwright = available('playwright');
  const axe = available('@axe-core/playwright');
  let launchable = false;
  if (playwright !== null && axe !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_RN_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-RNA-8 the CI job has Playwright, its browser and @axe-core/playwright]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-rn-a11y cases need Playwright, its Chromium and @axe-core/playwright (CI-only: the tests-playwright job)\n');
    return;
  }

  // ---- the self-test (UI-RNA-19, UI-RNA-19)
  const st = await node(['self-test']);
  eq('UI-RNA-19 the self-test passes in the CI image (exit)', 0, st.status);
  eq('UI-RNA-19 UI-RNA-19 the self-test prints its OK line and nothing else', 'ui-rn-a11y: self-test OK', st.stdout.trim());

  // ---- scan over a synthetic Storybook and screens
  const root = fx.project();
  const sb = path.join(root, 'storybook-static');
  const STORIES = {
    'btn--default': { ds: 'DS-BTN', state: 'default', html: '<div data-testid="DS-BTN@1"><div role="button" tabindex="0" aria-label="Go"><div dir="auto">Go</div></div><img alt="" src="http://example.invalid/pic.png" width="4" height="4"></div>' },
    'btn--hover': { ds: 'DS-BTN', state: 'hover', html: '<div data-testid="DS-BTN@1"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="24" height="24"><div role="button" tabindex="0" style="display:block;width:24px;height:24px"></div></div>' },
    'card--default': { ds: 'DS-CARD', state: 'default', html: '<div data-testid="DS-CARD@1"><div role="button" tabindex="0" aria-label="No focus style" style="outline:none">No focus style</div><div role="button" aria-label="Pointer only">Pointer only</div></div>' },
  };
  const index = { v: 5, entries: {} };
  for (const id of Object.keys(STORIES)) index.entries[id] = { type: 'story', id, name: id, title: id, importPath: id.startsWith('btn') ? './src/btn/btn.stories.tsx' : './src/card/card.stories.tsx' };
  put(sb, 'index.json', index);
  const iframe = (stories) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sb</title></head><body>
<div id="storybook-root"></div>
<script>
var S = ${JSON.stringify(stories)};
var s = S[new URLSearchParams(location.search).get('id')];
if (!s) { document.body.className = 'sb-show-errordisplay'; } else {
  document.getElementById('storybook-root').innerHTML = s.html;
  document.body.setAttribute('data-ui-rn-ds', s.ds);
  document.body.setAttribute('data-ui-rn-state', s.state);
  document.body.className = 'sb-show-main';
}
</script></body></html>
`;
  put(sb, 'iframe.html', iframe(STORIES));
  const pages = tmp('ui-rn-a11y-screens');
  for (const [name, html] of Object.entries(SCREEN_PAGES)) put(pages, name, html);
  const server = await serveStatic(pages);
  try {
    put(root, '.claude/ui-react-native.json', {
      screens: [
        { id: 'dialog', path: '/dialog.html' },
        { id: 'long', path: '/long.html' },
        { id: 'ext', path: '/ext.html' },
        { id: 'radio', path: '/radio.html' },
        { id: 'skipped', path: '/skipped.html' },
        { id: 'scroll', path: '/scroll.html' },
        { id: 'missing', path: '/nope.html' },
        { id: 'press-ok', path: '/clean.html', steps: [{ press: 'Tab' }] },
        { id: 'press-bad', path: '/clean.html', steps: [{ press: 'NoSuchKey' }] },
        { id: 'clean', path: '/clean.html' },
      ],
    });
    put(root, 'elements.txt', 'DS-BTN\nDS-CARD\n');
    const out = path.join(root, 'out');
    const r = await node(['scan', '--root', root, '--elements', path.join(root, 'elements.txt'), '--out', out], { UI_RN_APP_URL: server.url.replace('127.0.0.1', 'localhost') });
    eq('UI-RNA-11 a scan with findings exits 1', 1, r.status);
    const lines = r.stdout.trim().split('\n');
    eq('UI-RNA-11 the lines are sorted in byte order', lines.slice().sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))).join('\n'), lines.join('\n'));
    const axeLines = lines.filter((l) => l.startsWith('AXE '));
    eq('UI-RNA-13 exactly two axe findings, both in the root of the hover story: the image without an alternative and the Pressable-like element with a role and no name (aria-command-name)', 2, axeLines.length);
    check('UI-RNA-13 the fields are component, element, state, rule id, target, and the root is found by data-testid', axeLines[0].startsWith('AXE src/btn/btn.tsx DS-BTN hover aria-command-name ') && axeLines[1].startsWith('AXE src/btn/btn.tsx DS-BTN hover image-alt '), axeLines.join('\n'));
    check('UI-RNA-13 a component that sets a label and a role (the default story) gives no axe finding', !axeLines.some((l) => l.includes('DS-BTN default') || l.includes('DS-CARD')), axeLines.join('\n'));
    eq('UI-RNA-14 UI-RNA-17 the keyboard findings are exactly these, with the targets of the contract', [
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen scroll body > button#nostyle',
      'KEYBOARD-FOCUS-NOT-VISIBLE src/card/card.tsx DS-CARD default div:nth-child(1) > div:nth-child(1)',
      'KEYBOARD-UNREACHABLE src/card/card.tsx DS-CARD default div:nth-child(1) > div:nth-child(2)',
    ].join('\n'), lines.filter((l) => l.startsWith('KEYBOARD-')).join('\n'));
    eq('UI-RNA-17 UI-RNA-17 a status of 400 or more and a rejected key are SCREEN-FAILED, never a pass', [
      'SCREEN-FAILED - screen missing status 404',
      'SCREEN-FAILED - screen press-bad step 1',
    ].join('\n'), lines.filter((l) => l.startsWith('SCREEN-FAILED ')).join('\n'));
    eq('UI-RNA-14 a dialog that closes on Escape is no trap; the radio group, the skipped elements and the clean page give nothing', 0, lines.filter((l) => /screen (?:dialog|radio|skipped|press-ok|clean)\b/.test(l)).length);
    eq('UI-RNA-14 UI-RNA-14 a screen of 250 tab stops is cut off at the cap: no KEYBOARD-UNREACHABLE for the elements after it, and no trap, since Escape and Tab reach a new element', 0, lines.filter((l) => /screen long\b/.test(l)).length);
    eq('UI-RNA-18 the cut-off screen is recorded with the 200 elements reached, and it is the only one', 'screen long 200\n', fs.readFileSync(path.join(out, 'walk-cut-off.txt'), 'utf8'));
    eq('UI-RNA-18 a base URL on localhost works (the screens were opened), and the aborted requests of a story and of a screen are recorded with their state', 'http://example.invalid/lib.js screen ext\nhttp://example.invalid/pic.png DS-BTN default\n', fs.readFileSync(path.join(out, 'blocked-requests.txt'), 'utf8'));
    eq('UI-RNA-18 a blocked request is no finding: the ext screen is checked and clean', 0, lines.filter((l) => /screen ext\b/.test(l)).length);
    eq('UI-RNA-11 no other line', lines.length, axeLines.length + 3 + 2);
    check('UI-RNA-13 the raw axe result of a state and of a screen is kept', fs.existsSync(path.join(out, 'axe/src/btn/btn.tsx/DS-BTN/hover.json')) && fs.existsSync(path.join(out, 'axe/screens/clean.json')));
    check('UI-RNA-13 incomplete results are in the JSON, not among the findings', Array.isArray(JSON.parse(fs.readFileSync(path.join(out, 'axe/screens/clean.json'), 'utf8')).incomplete));

    // The clean states give the OK line with the number of states.
    put(root, '.claude/ui-react-native.json', { screens: [{ id: 'clean', path: '/clean.html' }, { id: 'radio', path: '/radio.html' }] });
    put(root, 'btn.txt', 'DS-BTN\n');
    put(sb, 'index.json', { v: 5, entries: { 'btn--default': index.entries['btn--default'] } });
    const ok = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out2')], { UI_RN_APP_URL: server.url });
    check('UI-RNA-11 a state without a story is MISSING-STORY, the rest is checked', ok.status === 1 && ok.stdout.trim() === 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', ok.stdout + ok.stderr);
    put(root, 'design/palette/DS-BTN.json', Object.assign(JSON.parse(fs.readFileSync(path.join(root, 'design/palette/DS-BTN.json'), 'utf8')), {
      states: [{ name: 'default', sample: 'design/samples/btn-default.sample.tsx' }],
    }));
    const clean = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out3')], { UI_RN_APP_URL: server.url });
    eq('UI-RNA-11 a clean run prints the OK line with one story and two screens (exit)', 0, clean.status);
    eq('UI-RNA-11 a clean run prints the OK line with one story and two screens (line)', 'ui-rn-a11y: OK (3 states)', clean.stdout.trim());

    // A story that fails to render is a failed run (UI-RNA-12): one message on standard error, no OK line.
    put(sb, 'iframe.html', iframe({}));
    const broken = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out4')], { UI_RN_APP_URL: server.url });
    eq('UI-RNA-12 a story that fails to render is exit 1', 1, broken.status);
    check('UI-RNA-12 one message names the story, no OK line', broken.stderr.trim() === 'ui-rn-a11y: the story btn--default failed to render' && !/OK/.test(broken.stdout), broken.stderr + broken.stdout);

    // A screen on a base URL that does not answer at all is a failed run, not a finding.
    put(root, 'none.txt', 'ui-rn-screenshots: skipped (no affected element)\n');
    const dead = await node(['scan', '--root', root, '--elements', path.join(root, 'none.txt'), '--out', path.join(root, 'out5')], { UI_RN_APP_URL: 'http://127.0.0.1:1' });
    check('UI-RNA-12 an application that does not answer is exit 1 with one message', dead.status === 1 && /cannot be opened/.test(dead.stderr) && !/OK/.test(dead.stdout), dead.stderr);
  } finally {
    await server.close();
  }
}

main().then(() => finish('the self-test passes in the real browser, and scan finds exactly the axe violation, the unreachable and unfocused elements and the failed screens on a synthetic Storybook and served screens, passes a dialog that closes on Escape, a radio group and the elements the walk must not demand, judges focus on a scrolled page, and fails a run whose story does not render or whose application does not answer'))
  .catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
