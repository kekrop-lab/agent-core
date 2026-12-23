// tests/lib/ui-web-a11y-browser-cases.cjs — the REAL accessibility gate of stack/ui-web (tooling/ui-web-a11y.cjs; facts UI-WA-6, UI-WA-9..13, UI-WA-19, UI-WA-20,
// UI-WA-22): the self-test, and `scan` over a synthetic built Storybook and over served screens. No fake of Playwright or axe.
// Run by tests/ui-web-a11y-browser.test.sh. The shared helpers are tests/lib/ui-a11y-browser-harness.cjs.
//
// CI-only: without Playwright, its browser and @axe-core/playwright it prints a SKIP line and exits 0, unless the variable of
// the layer (UI_WEB_A11Y_REQUIRE_BROWSER / UI_RN_A11Y_REQUIRE_BROWSER, set by the CI job) is 1.

'use strict';

const { check, eq, tmp, put } = require('./ui-assert.cjs');
const { fs, path, WEB, serveStatic, command, SCREEN_PAGES, storybook, project, browserCases } = require('./ui-a11y-browser-harness.cjs');

const fx = WEB.fx;
const node = command(WEB);

async function cases() {
  // ---- the self-test (UI-WA-12, UI-WA-22)
  const st = await node(['self-test']);
  eq('UI-WA-12 the self-test passes in the CI image (exit)', 0, st.status);
  eq('UI-WA-12 UI-WA-22 UI-WA-34 the self-test prints its OK line and nothing else', 'ui-web-a11y: self-test OK', st.stdout.trim());

  // ---- scan over a synthetic Storybook and screens
  const STORIES = {
    'btn--default': { ds: 'DS-BTN', state: 'default', html: '<div data-ds="DS-BTN@1"><button type="button">Go</button><img alt="" src="http://example.invalid/pic.png" width="4" height="4"></div>' },
    'btn--hover': { ds: 'DS-BTN', state: 'hover', html: '<div data-ds="DS-BTN@1"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="24" height="24"></div>' },
    'card--default': { ds: 'DS-CARD', state: 'default', html: '<div data-ds="DS-CARD@1"><button type="button" style="outline:none">No focus style</button><span role="button">Pointer only</span></div>' },
  };
  const { root, sb, index } = project(WEB, STORIES);
  const pages = tmp('ui-web-a11y-screens');
  for (const [name, html] of Object.entries(SCREEN_PAGES)) put(pages, name, html);
  const shipped = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-a11y-fixtures.cjs')).files('data-ds');
  for (const name of ['dialog-modal.html', 'dialog-leak.html']) put(pages, name, shipped[name]);
  const server = await serveStatic(pages);
  try {
    put(root, '.claude/ui-web.json', {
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
    const r = await node(['scan', '--root', root, '--elements', path.join(root, 'elements.txt'), '--out', out], { UI_WEB_APP_URL: server.url.replace('127.0.0.1', 'localhost') });
    eq('UI-WA-7 a scan with findings exits 1', 1, r.status);
    const lines = r.stdout.trim().split('\n');
    eq('UI-WA-7 the lines are sorted in byte order', lines.slice().sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))).join('\n'), lines.join('\n'));
    const axeLines = lines.filter((l) => l.startsWith('AXE '));
    eq('UI-WA-6 exactly one axe finding: the image without an alternative, in the root of the hover story', 1, axeLines.length);
    check('UI-WA-6 its fields: component, element, state, rule id, target', axeLines[0].startsWith('AXE src/btn/btn.tsx DS-BTN hover image-alt '), axeLines[0]);
    eq('UI-WA-10 UI-WA-20 the keyboard findings are exactly these, with the targets of the contract', [
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen scroll body > button#nostyle',
      'KEYBOARD-FOCUS-NOT-VISIBLE src/card/card.tsx DS-CARD default div:nth-child(1) > button:nth-child(1)',
      'KEYBOARD-UNREACHABLE src/card/card.tsx DS-CARD default div:nth-child(1) > span:nth-child(2)',
    ].join('\n'), lines.filter((l) => l.startsWith('KEYBOARD-')).join('\n'));
    eq('UI-WA-19 UI-WA-20 a status of 400 or more and a rejected key are SCREEN-FAILED, never a pass', [
      'SCREEN-FAILED - screen missing status 404',
      'SCREEN-FAILED - screen press-bad step 1',
    ].join('\n'), lines.filter((l) => l.startsWith('SCREEN-FAILED ')).join('\n'));
    eq('UI-WA-11 a dialog that closes on Escape is no trap; the radio group, the skipped elements and the clean page give nothing', 0, lines.filter((l) => /screen (?:dialog|radio|skipped|press-ok|clean)\b/.test(l)).length);
    eq('UI-WA-10 UI-WA-11 a screen of 250 tab stops is cut off at the cap: no KEYBOARD-UNREACHABLE for the elements after it, and no trap, since Escape and Tab reach a new element', 0, lines.filter((l) => /screen long\b/.test(l)).length);
    eq('UI-WA-26 the cut-off screen is recorded with the 200 elements reached, and it is the only one', 'screen long 200\n', fs.readFileSync(path.join(out, 'walk-cut-off.txt'), 'utf8'));
    eq('UI-WA-24 a base URL on localhost works (the screens were opened), and the aborted requests of a story and of a screen are recorded with their state', 'http://example.invalid/lib.js screen ext\nhttp://example.invalid/pic.png DS-BTN default\n', fs.readFileSync(path.join(out, 'blocked-requests.txt'), 'utf8'));
    eq('UI-WA-24 a blocked request is no finding: the ext screen is checked and clean', 0, lines.filter((l) => /screen ext\b/.test(l)).length);
    eq('UI-WA-7 no other line', lines.length, axeLines.length + 3 + 2);
    check('UI-WA-6 the raw axe result of a state and of a screen is kept', fs.existsSync(path.join(out, 'axe/src/btn/btn.tsx/DS-BTN/hover.json')) && fs.existsSync(path.join(out, 'axe/screens/clean.json')));
    check('UI-WA-6 incomplete results are in the JSON, not among the findings', Array.isArray(JSON.parse(fs.readFileSync(path.join(out, 'axe/screens/clean.json'), 'utf8')).incomplete));

    // UI-WA-27 UI-WA-28 UI-WA-30 UI-WA-31 UI-WA-32: named states, a setup script and a fill step, through the real command. The finding lines are checked
    // up to the rule id, since the target of an axe node is the browser's own text.
    put(root, 'e2e/seed.js', "if (arguments[0].screen !== 'seeded' || arguments[0].state !== null || arguments[0].path !== '/clean.html') throw new Error('unexpected argument');\nvar b = document.createElement('button'); b.type = 'button'; document.body.appendChild(b);\n");
    put(root, 'e2e/storage.js', "localStorage.setItem('signed', '1');\nvar b = document.createElement('button'); b.type = 'button'; document.body.appendChild(b);\n");
    put(root, 'e2e/hang.js', "await new Promise(function () {});\n");
    put(root, 'e2e/boom.js', "await Promise.reject(new Error('boom'));\n");
    put(root, '.claude/ui-web.json', {
      screens: [
        { id: 'multi', path: '/clean.html', states: [{ name: 'plain' }, { name: 'typed', path: '/input.html', steps: [{ fill: '#f', value: 'typed' }] }, { name: 'bad-key', steps: [{ press: 'NoSuchKey' }] }] },
        { id: 'seeded', path: '/clean.html', setup: 'e2e/seed.js' },
        { id: 'signed-in', path: '/clean.html', setup: 'e2e/storage.js' },
        { id: 'later', path: '/storage.html' },
        { id: 'later-allowed', path: '/storage.html', allowEmpty: true },
        { id: 'real-modal', path: '/dialog-modal.html', steps: [{ click: '#open' }], dialog: '#dialog' },
        { id: 'real-leak', path: '/dialog-leak.html', states: [{ name: 'open', steps: [{ click: '#open' }], dialog: '#dialog' }] },
        { id: 'dialog-gone', path: '/clean.html', dialog: '#nothing' },
        { id: 'dialog-rejected', path: '/clean.html', dialog: '##' },
        { id: 'hang', path: '/clean.html', setup: 'e2e/hang.js' },
        { id: 'broken-setup', path: '/clean.html', setup: 'e2e/boom.js', states: [{ name: 'one' }] },
      ],
    });
    put(root, 'skip.txt', 'ui-web-screenshots: skipped (no affected element)\n');
    const st = await node(['scan', '--root', root, '--elements', path.join(root, 'skip.txt'), '--out', path.join(root, 'out-states')], { UI_WEB_APP_URL: server.url });
    eq('UI-WA-27 UI-WA-28 UI-WA-30 UI-WA-31 UI-WA-32 a state, a fill step, a setup script and a failing setup are checked, and the lines name the state (exit)', 1, st.status);
    eq('UI-WA-27 UI-WA-28 UI-WA-30 UI-WA-31 UI-WA-27 UI-WA-30 UI-WA-32 UI-WA-33 UI-WA-34 UI-WA-36 UI-WA-37 UI-WA-38 the findings are exactly these (no state carries storage to the next, a setup that never settles is a setup failure), the state written as <id>/<state-name>', [
      'AXE - screen multi/typed button-name',
      'AXE - screen seeded button-name',
      'AXE - screen signed-in button-name',
      'DIALOG-FOCUS-ESCAPED - screen real-leak/open body > p:nth-child(4) > button#after',
      'DIALOG-MISSING - screen dialog-gone #nothing',
      'KEYBOARD-EMPTY - screen later',
      'SCREEN-FAILED - screen broken-setup/one setup',
      'SCREEN-FAILED - screen dialog-rejected dialog',
      'SCREEN-FAILED - screen hang setup',
      'SCREEN-FAILED - screen multi/bad-key step 1',
    ].join('\n'), st.stdout.trim().split('\n').map((l) => (l.startsWith('AXE ') ? l.split(' ').slice(0, 5).join(' ') : l)).join('\n'));
    check('UI-WA-27 UI-WA-28 UI-WA-30 UI-WA-31 UI-WA-32 a named state keeps its raw axe result under the screen id', fs.existsSync(path.join(root, 'out-states/axe/screens/multi/plain.json')) && fs.existsSync(path.join(root, 'out-states/axe/screens/seeded.json')));

    // A screen on a base URL that does not answer at all is a failed run, not a finding.
    put(root, 'none.txt', 'ui-web-screenshots: skipped (no affected element)\n');
    const dead = await node(['scan', '--root', root, '--elements', path.join(root, 'none.txt'), '--out', path.join(root, 'out5')], { UI_WEB_APP_URL: 'http://127.0.0.1:1' });
    check('UI-WA-8 an application that does not answer is exit 1 with one message', dead.status === 1 && /cannot be opened/.test(dead.stderr) && !/OK/.test(dead.stdout), dead.stderr);

    // UI-WA-57, UI-WA-10: a story that paints the focus ring with a class looks the same with and without focus. Without the key it is
    // KEYBOARD-FOCUS-NOT-VISIBLE (what the unfixed gate says with or without it), with the key on that state it is not; the control with
    // no ring in the ordinary state is reported either way.
    const ringRoot = fx.project();
    const ringSb = path.join(ringRoot, 'storybook-static');
    const ringStyle = '<style>button{outline:none}button.ring{outline:3px solid #00f}</style>';
    put(ringSb, 'index.json', { v: 5, entries: { 'btn--default': index.entries['btn--default'], 'btn--hover': index.entries['btn--hover'] } });
    put(ringSb, 'iframe.html', storybook(WEB, {
      'btn--default': { ds: 'DS-BTN', state: 'default', html: `<div data-ds="DS-BTN@1"><button type="button">Go</button></div>${ringStyle}` },
      'btn--hover': { ds: 'DS-BTN', state: 'hover', html: `<div data-ds="DS-BTN@1"><button class="ring" type="button">Go</button></div>${ringStyle}` },
    }));
    put(ringRoot, 'btn.txt', 'DS-BTN\n');
    const ringScan = async (outName) => (await node(['scan', '--root', ringRoot, '--elements', path.join(ringRoot, 'btn.txt'), '--out', path.join(ringRoot, outName)])).stdout.trim().split('\n');
    const ringLine = (state) => `KEYBOARD-FOCUS-NOT-VISIBLE src/btn/btn.tsx DS-BTN ${state} div:nth-child(1) > button:nth-child(1)`;
    const without = await ringScan('out-ring');
    eq('UI-WA-10 UI-WA-57 without the key the class-painted ring is reported, as is the control with no ring', [ringLine('default'), ringLine('hover')].join('\n'), without.join('\n'));
    const passport = path.join(ringRoot, 'src/ui/base/controls/btn/design/btn.json');
    const ringSpec = JSON.parse(fs.readFileSync(passport, 'utf8'));
    ringSpec.states.find((s) => s.name === 'hover').emulatesFocus = true;
    put(ringRoot, 'src/ui/base/controls/btn/design/btn.json', ringSpec);
    eq('UI-WA-57 with the key the state is not judged for a visible focus, the ordinary state still is', ringLine('default'), (await ringScan('out-ring-key')).join('\n'));
  } finally {
    await server.close();
  }
}

browserCases(WEB, cases, 'the self-test passes in the real browser, and scan finds exactly the axe violation, the unreachable and unfocused elements and the failed screens on a synthetic Storybook and served screens, passes a dialog that closes on Escape, a radio group and the elements the walk must not demand, judges focus on a scrolled page, and fails a run whose story does not render or whose application does not answer');
