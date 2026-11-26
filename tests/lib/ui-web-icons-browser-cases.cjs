// tests/lib/ui-web-icons-browser-cases.cjs — the cases of tests/ui-web-icons-browser.test.sh (facts UI-WEB-54, UI-WEB-56,
// UI-MCK-8): a sample page that links the generated copy of a stylesheet (`<name>.inline.css`, built by
// ui-web-icons.cjs) and is rendered from file:// by the real ui-web-shot.cjs shows the icon pixels. The icon is a
// CSS mask over a red square: its left half is opaque, its right half empty, so a mask that did not load would show
// a red right half (and a copy that kept the file URL would lose the mask from file://).
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright installs them). Without them it prints a SKIP
// line and exits 0, unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a
// failure. Node core only apart from Playwright.
//
// Also here (fact UI-WEB-83): the scope root of an element stylesheet, the pair `[data-ds="<ID>"], [data-ds^="<ID>@"]`,
// applies its `@scope` rule in the real browser to an element tagged `<ID>@<n>` and to one tagged `<ID>`, and not to one tagged
// `<ID>X@1`, whose ID only shares a prefix. The check of the root text is tests/ui-web-class-ownership.test.sh.
// And (facts UI-WEB-102, UI-WEB-114): a rule that only the base stylesheet holds applies to the root of a derived element, whose
// `data-ds` names the derived element, through the third selector `[data-ds].<root class>`, and does not with the pair alone.

'use strict';

const path = require('path');
const fs = require('fs');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const ICONS = path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-icons.cjs');
const SHOT = path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-shot.cjs');
const png = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-png.cjs'));

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// The pixel [r, g, b] of an 8-bit RGB or RGBA image, the two formats Chromium writes.
function pixel(img, x, y) {
  const channels = img.colorType === 6 ? 4 : 3;
  if (img.bitDepth !== 8 || (img.colorType !== 2 && img.colorType !== 6)) throw new Error(`unexpected PNG format: colorType ${img.colorType}, bitDepth ${img.bitDepth}`);
  const row = img.rows[y];
  return [row[x * channels], row[x * channels + 1], row[x * channels + 2]];
}

async function main() {
  const playwright = available('playwright');
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-MCK-8 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-web-icons browser cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    return;
  }

  const root = tmp('ui-web-icons-browser');
  put(root, 'design/style/icons/half.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="2" height="4"/></svg>');
  put(root, 'design/style/a.css', '* { margin: 0; }\nbody { background: #fff; }\n.icon { width: 40px; height: 40px; background: #f00; mask-image: url("icons/half.svg"); mask-size: 100% 100%; mask-repeat: no-repeat; }\n');
  const built = run(ICONS, ['--root', root, 'build']);
  eq('UI-WEB-55 the copy is built (exit)', 0, built.status);
  put(root, 'design/samples/s.html', '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="../style/a.inline.css"><div class="icon" data-ds="DS-ICON@1"></div>\n');

  const out = path.join(root, 'out');
  const shot = run(SHOT, ['--root', root, path.join(root, 'design/samples/s.html'), '--out', out], { cwd: REPO });
  eq('UI-WEB-21 the sample is rendered from file:// (exit)', 0, shot.status);
  check('UI-WEB-21 the render wrote the PNG', fs.existsSync(path.join(out, 's.png')), shot.stderr);
  if (fs.existsSync(path.join(out, 's.png'))) {
    const img = png.decode(fs.readFileSync(path.join(out, 's.png')));
    eq('UI-WEB-56 UI-MCK-8 the opaque half of the inlined mask shows the icon pixels (red)', '255,0,0', pixel(img, 10, 20).join(','));
    eq('UI-WEB-56 UI-MCK-8 the empty half of the inlined mask shows the page behind it (white), so the mask is applied', '255,255,255', pixel(img, 30, 20).join(','));
  }
  // UI-WEB-83: the scope root pair, in the real browser (a computed style, so the rule is judged by the engine's own @scope).
  const scopeRoot = tmp('ui-web-scope-root-browser');
  put(scopeRoot, 'style.css', '@scope ([data-ds="DS-CHIP"], [data-ds^="DS-CHIP@"]) to ([data-ds]) {\n  :scope { padding-top: 7px; }\n  .label { padding-top: 5px; }\n}\n');
  put(scopeRoot, 'page.html', '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="style.css">' +
    '<div id="versioned" data-ds="DS-CHIP@3"><span class="label" id="versioned-label">a</span></div>' +
    '<div id="plain" data-ds="DS-CHIP"><span class="label" id="plain-label">a</span></div>' +
    '<div id="longer" data-ds="DS-CHIPX@1"><span class="label" id="longer-label">a</span></div>' +
    '<div id="nested" data-ds="DS-CHIP"><div data-ds="DS-OTHER@1"><span class="label" id="nested-label">a</span></div></div>\n');
  const browser = await playwright.chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`file://${path.join(scopeRoot, 'page.html').split(path.sep).join('/')}`);
    const top = (id) => page.evaluate((i) => getComputedStyle(document.getElementById(i)).paddingTop, id);
    eq('UI-WEB-83 the pair root applies its scoped rule to an element tagged <ID>@<n>', '7px', await top('versioned'));
    eq('UI-WEB-83 the pair root applies its scoped rule to an element tagged <ID>', '7px', await top('plain'));
    eq('UI-WEB-83 the pair root does not apply it to an element tagged <ID>X@1, an ID that only shares a prefix', '0px', await top('longer'));
    eq('UI-WEB-83 a class rule inside the block reaches the content of an <ID>@<n> root', '5px', await top('versioned-label'));
    eq('UI-WEB-83 a class rule inside the block reaches the content of an <ID> root', '5px', await top('plain-label'));
    eq('UI-WEB-83 a class rule inside the block does not reach the content of an <ID>X@1 element', '0px', await top('longer-label'));
    eq('UI-WEB-83 the limit to ([data-ds]) still stops the block at a nested element root', '0px', await top('nested-label'));

    // UI-WEB-114 UI-WEB-102: a rule that only the base stylesheet holds reaches the root of a derived element through the third
    // selector; the pair alone does not (the root's data-ds names the derived element). Each page links one base sheet.
    const THIRD = '@scope ([data-ds="DS-INPUT"], [data-ds^="DS-INPUT@"], [data-ds].ds-input) to ([data-ds]) {\n  :scope { padding-top: 7px; }\n  .input-label { padding-top: 5px; }\n}\n';
    const PAIR_ONLY = THIRD.replace(', [data-ds].ds-input', '');
    const derived = '<div id="base" data-ds="DS-INPUT" class="ds-input"><span class="input-label" id="base-label">a</span></div>' +
      '<div id="derived" data-ds="DS-FIELD-NUMBER" class="ds-input ds-field-number"><span class="input-label" id="derived-label">a</span></div>' +
      '<div id="stranger" data-ds="DS-OTHER" class="other"><span class="input-label" id="stranger-label">a</span></div>' +
      '<div id="host" data-ds="DS-FIELD-NUMBER" class="ds-input ds-field-number"><div data-ds="DS-OTHER" class="other"><span class="input-label" id="inner-label">a</span></div></div>\n';
    put(scopeRoot, 'base-third.css', THIRD);
    put(scopeRoot, 'base-pair.css', PAIR_ONLY);
    put(scopeRoot, 'derived-third.html', `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="base-third.css">${derived}`);
    put(scopeRoot, 'derived-pair.html', `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="base-pair.css">${derived}`);
    await page.goto(`file://${path.join(scopeRoot, 'derived-third.html').split(path.sep).join('/')}`);
    eq('UI-WEB-114 the base rule applies to the base root', '7px', await top('base'));
    eq('UI-WEB-114 UI-WEB-102 a base-only rule on :scope applies to the root of a derived element through the third selector', '7px', await top('derived'));
    eq('UI-WEB-114 UI-WEB-102 a base-only class rule applies to the content of a derived root', '5px', await top('derived-label'));
    eq('UI-WEB-114 the base rule does not apply to the root of an element outside the chain, which does not carry the root class', '0px', await top('stranger'));
    eq('UI-WEB-114 the base rule does not reach the content of an element outside the chain', '0px', await top('stranger-label'));
    eq('UI-WEB-114 UI-WEB-83 the limit still stops the base rule at an element root nested in a derived element', '0px', await top('inner-label'));
    await page.goto(`file://${path.join(scopeRoot, 'derived-pair.html').split(path.sep).join('/')}`);
    eq('UI-WEB-102 the pair alone applies to the base root', '7px', await top('base'));
    eq('UI-WEB-102 the pair alone does not match the root of a derived element, whose data-ds names the derived element', '0px', await top('derived'));
    eq('UI-WEB-102 the pair alone does not reach the content of a derived element', '0px', await top('derived-label'));
  } finally {
    await browser.close();
  }
  finish('the scope root pair of an element stylesheet applies in the real browser to <ID>@<n> and to <ID> and not to <ID>X@1; a sample that links the generated copy of a stylesheet and is rendered from file:// shows the icon pixels of its mask');
}

main();
