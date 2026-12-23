// tests/lib/ui-rn-a11y-browser-cases.cjs — the REAL accessibility gate of stack/ui-react-native (tooling/ui-rn-a11y.cjs; facts UI-RNA-11 to UI-RNA-14, UI-RNA-17,
// UI-RNA-18, UI-RNA-19): the self-test, and `scan` over a synthetic built Storybook, whose stories are written the way
// react-native-web renders a component, and over served screens. No fake of Playwright or axe.
// Run by tests/ui-rn-a11y-browser.test.sh. The shared helpers are tests/lib/ui-a11y-browser-harness.cjs.
//
// CI-only: without Playwright, its browser and @axe-core/playwright it prints a SKIP line and exits 0, unless the variable of
// the layer (UI_WEB_A11Y_REQUIRE_BROWSER / UI_RN_A11Y_REQUIRE_BROWSER, set by the CI job) is 1.

'use strict';

const { check, eq, tmp, put } = require('./ui-assert.cjs');
const { fs, path, RN, serveStatic, command, SCREEN_PAGES, storybook, project, browserCases } = require('./ui-a11y-browser-harness.cjs');

const fx = RN.fx;
const node = command(RN);

async function cases() {
  // ---- the self-test (UI-RNA-19, UI-RNA-19)
  const st = await node(['self-test']);
  eq('UI-RNA-19 the self-test passes in the CI image (exit)', 0, st.status);
  eq('UI-RNA-19 UI-RNA-39 the self-test prints its OK line and nothing else', 'ui-rn-a11y: self-test OK', st.stdout.trim());

  // ---- scan over a synthetic Storybook and screens
  const STORIES = {
    'btn--default': { ds: 'DS-BTN', state: 'default', html: '<div data-testid="DS-BTN@1"><div role="button" tabindex="0" aria-label="Go"><div dir="auto">Go</div></div><img alt="" src="http://example.invalid/pic.png" width="4" height="4"></div>' },
    'btn--hover': { ds: 'DS-BTN', state: 'hover', html: '<div data-testid="DS-BTN@1"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="24" height="24"><div role="button" tabindex="0" style="display:block;width:24px;height:24px"></div></div>' },
    'card--default': { ds: 'DS-CARD', state: 'default', html: '<div data-testid="DS-CARD@1"><div role="button" tabindex="0" aria-label="No focus style" style="outline:none">No focus style</div><div role="button" aria-label="Pointer only">Pointer only</div></div>' },
  };
  const { root, sb, index } = project(RN, STORIES);
  const pages = tmp('ui-rn-a11y-screens');
  for (const [name, html] of Object.entries(SCREEN_PAGES)) put(pages, name, html);
  const shipped = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-a11y-fixtures.cjs')).files('data-testid');
  for (const name of ['dialog-modal.html', 'dialog-leak.html']) put(pages, name, shipped[name]);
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

    // UI-RNA-32 UI-RNA-33 UI-RNA-35 UI-RNA-36 UI-RNA-37: named states, a setup script and a fill step, through the real command. The finding lines are checked
    // up to the rule id, since the target of an axe node is the browser's own text.
    put(root, 'e2e/seed.js', "if (arguments[0].screen !== 'seeded' || arguments[0].state !== null || arguments[0].path !== '/clean.html') throw new Error('unexpected argument');\nvar b = document.createElement('button'); b.type = 'button'; document.body.appendChild(b);\n");
    put(root, 'e2e/storage.js', "localStorage.setItem('signed', '1');\nvar b = document.createElement('button'); b.type = 'button'; document.body.appendChild(b);\n");
    put(root, 'e2e/hang.js', "await new Promise(function () {});\n");
    put(root, 'e2e/boom.js', "await Promise.reject(new Error('boom'));\n");
    put(root, '.claude/ui-react-native.json', {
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
    put(root, 'skip.txt', 'ui-rn-screenshots: skipped (no affected element)\n');
    const st = await node(['scan', '--root', root, '--elements', path.join(root, 'skip.txt'), '--out', path.join(root, 'out-states')], { UI_RN_APP_URL: server.url });
    eq('UI-RNA-32 UI-RNA-33 UI-RNA-35 UI-RNA-36 UI-RNA-37 a state, a fill step, a setup script and a failing setup are checked, and the lines name the state (exit)', 1, st.status);
    eq('UI-RNA-32 UI-RNA-33 UI-RNA-35 UI-RNA-36 UI-RNA-37 UI-RNA-38 UI-RNA-39 UI-RNA-41 UI-RNA-42 UI-RNA-43 the findings are exactly these, the state written as <id>/<state-name>', [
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
    check('UI-RNA-32 UI-RNA-33 UI-RNA-35 UI-RNA-36 UI-RNA-37 a named state keeps its raw axe result under the screen id', fs.existsSync(path.join(root, 'out-states/axe/screens/multi/plain.json')) && fs.existsSync(path.join(root, 'out-states/axe/screens/seeded.json')));

    // The clean states give the OK line with the number of states.
    put(root, '.claude/ui-react-native.json', { screens: [{ id: 'clean', path: '/clean.html' }, { id: 'radio', path: '/radio.html' }] });
    put(root, 'btn.txt', 'DS-BTN\n');
    put(sb, 'index.json', { v: 5, entries: { 'btn--default': index.entries['btn--default'] } });
    const ok = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out2')], { UI_RN_APP_URL: server.url });
    check('UI-RNA-11 a state without a story is MISSING-STORY, the rest is checked', ok.status === 1 && ok.stdout.trim() === 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', ok.stdout + ok.stderr);
    put(root, 'src/ui/base/controls/btn/design/btn.json', Object.assign(JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8')), {
      states: [{ name: 'default', sample: 'src/ui/base/controls/btn/design/samples/default.sample.tsx' }],
    }));
    const clean = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out3')], { UI_RN_APP_URL: server.url });
    eq('UI-RNA-11 a clean run prints the OK line with one story and two screens (exit)', 0, clean.status);
    eq('UI-RNA-11 a clean run prints the OK line with one story and two screens (line)', 'ui-rn-a11y: OK (3 states)', clean.stdout.trim());

    // A story that fails to render is a failed run (UI-RNA-12): one message on standard error, no OK line.
    put(sb, 'iframe.html', storybook(RN, {}));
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

browserCases(RN, cases, 'the self-test passes in the real browser, and scan finds exactly the axe violation, the unreachable and unfocused elements and the failed screens on a synthetic Storybook and served screens, passes a dialog that closes on Escape, a radio group and the elements the walk must not demand, judges focus on a scrolled page, and fails a run whose story does not render or whose application does not answer');
