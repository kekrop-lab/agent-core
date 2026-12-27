// tests/lib/ui-web-ondemand-browser-cases.cjs — the cases of tests/ui-web-ondemand-browser.test.sh (facts UI-WEB-26, UI-WEB-137, UI-WEB-141,
// UI-WEB-147): the mode `ondemand` of the job script of stack/ui-web run with the REAL renderer (Playwright's Chromium, never --renderer) on a
// fixture palette of two elements that each have a sample and a committed baseline. One sample is changed, so a full `compare` prints
// STALE-BASELINE for it; the on-demand run for that element proposes a baseline; copied unchanged into the fixture, it makes a full `compare`
// print no STALE-BASELINE and no MISSING-BASELINE and exit 0. The install and the Storybook build of the job are the fixture commands of
// UI_WEB_INSTALL and UI_WEB_STORYBOOK_BUILD: the build of a real Storybook is not this test. The seconds of each step are printed (TIMING lines) for
// the log of the CI job.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright runs it in the layer's Playwright image with UI_WEB_A11Y_REQUIRE_BROWSER=1).
// Without them it prints a SKIP line and exits 0, unless that variable is 1, where their absence is a failure. Node core only apart from Playwright.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, finish, reached } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const REPO = fx.repo;
const SCRIPT = ['.claude', 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs'].join('/');
const JOB = '.claude/stack/ui-web/tooling/ui-web-screenshots-job.sh';

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// The two elements of the fixture palette: the entity folder, and the colour of the sample of its one state.
const ELEMENTS = [['DS-ONE', 'one'], ['DS-TWO', 'two']];
const dir = (lower) => `src/ui/base/controls/${lower}`;
const sampleHtml = (id, rgb) => `<!doctype html><html><body style="margin:0"><div data-ds="${id}@1" style="width:40px;height:20px;background:rgb(${rgb})"></div></body></html>\n`;

function palette() {
  const root = tmp('ui-web-ondemand-browser');
  for (const [id, lower] of ELEMENTS) {
    put(root, `${dir(lower)}/design/${lower}.json`, {
      level: 'base', id, version: 1, sizes: [], variants: [], events: [], textSlots: [], styles: [`${dir(lower)}/design/${lower}.css`],
      states: [{ name: 'default', sample: `${dir(lower)}/design/samples/default.html` }],
    });
    put(root, `${dir(lower)}/design/${lower}.css`, `.${lower} { }\n`);
    put(root, `${dir(lower)}/design/samples/default.html`, sampleHtml(id, lower === 'one' ? '255,0,0' : '0,0,255'));
  }
  put(root, 'design/style/reset.css', '* { }\n');
  put(root, 'design/tokens/t.json', { a: { $value: '1' } });
  put(root, '.claude/ui-affected.json', { tokens: ['design/tokens'], roots: ['design/style'], globalBase: ['design/style/reset.css'] });
  put(root, '.claude/ui-web.json', { viewport: '200x100' });
  fx.copyDir(path.join(REPO, 'stack', 'ui-web'), path.join(root, '.claude', 'stack', 'ui-web'));
  fx.copyDir(path.join(REPO, 'stack', 'ui'), path.join(root, '.claude', 'stack', 'ui'));
  // The fixture commands of the job: the install leaves the one package the job requires, the build leaves an index with no story.
  put(root, 'tools/install.sh', '#!/bin/sh\nmkdir -p node_modules/storybook\necho "{}" > node_modules/storybook/package.json\n');
  put(root, 'tools/build.sh', '#!/bin/sh\nmkdir -p storybook-static\necho \'{"v":5,"entries":{}}\' > storybook-static/index.json\n');
  return root;
}

function node(root, args) {
  const r = cp.spawnSync(process.execPath, [path.join(root, SCRIPT), ...args], { cwd: root, encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout.trim(), stderr: r.stderr.trim() };
}
// A full compare reads the index of a built Storybook even with no story to open; the job removes its build when it ends, so each compare
// starts from a fresh fixture build, as a full job would.
const compareAll = (root, out) => {
  cp.spawnSync('sh', ['tools/build.sh'], { cwd: root });
  const list = path.join(root, `${out}-elements.txt`);
  fs.writeFileSync(list, `${ELEMENTS.map(([id]) => id).join('\n')}\n`);
  const started = Date.now();
  const r = node(root, ['compare', '--elements', list, '--out', path.join(root, out)]);
  return Object.assign(r, { seconds: ((Date.now() - started) / 1000).toFixed(1) });
};
const png = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')));
const baselineRel = (lower) => `${dir(lower)}/design/baselines/default.png`;

async function main() {
  const playwright = available('playwright');
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-WEB-147 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: the on-demand browser cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    reached();
    return;
  }

  const root = palette();
  const image = fs.readFileSync(path.join(REPO, 'stack', 'ui-web', 'ci', 'ui-web-screenshots.yml'), 'utf8').match(/UI_WEB_IMAGE: "([^"]+)"/)[1].replace('$CI_REGISTRY_IMAGE', 'registry.invalid/project');

  // The starting point: both elements have a committed baseline, the one the full job proposes for the samples as they are.
  const first = compareAll(root, 'out-first');
  eq('UI-WEB-147 the fixture starts with no baseline: both are MISSING-BASELINE (exit 1)', '1|MISSING-BASELINE DS-ONE default\nMISSING-BASELINE DS-TWO default', `${first.status}|${first.stdout}`);
  for (const [id, lower] of ELEMENTS) {
    fs.mkdirSync(path.join(root, ...dir(lower).split('/'), 'design', 'baselines'), { recursive: true });
    fs.copyFileSync(path.join(root, 'out-first', id, 'default.png'), path.join(root, ...baselineRel(lower).split('/')));
  }
  const clean = compareAll(root, 'out-clean');
  eq('UI-WEB-147 with a baseline each, a full compare is clean (exit)', 0, clean.status);
  check('UI-WEB-147 and prints no finding', !/STALE-BASELINE|MISSING-BASELINE|MISMATCH/.test(clean.stdout), clean.stdout);

  // The sample of one element changes: a full compare prints STALE-BASELINE for it and for it alone.
  put(root, `${dir('one')}/design/samples/default.html`, sampleHtml('DS-ONE', '0,255,0'));
  const stale = compareAll(root, 'out-stale');
  eq('UI-WEB-147 after the sample of DS-ONE changed, a full compare is red (exit 1)', 1, stale.status);
  check('UI-WEB-147 it prints STALE-BASELINE for DS-ONE', /^STALE-BASELINE DS-ONE default\b/m.test(stale.stdout), stale.stdout);
  check('UI-WEB-147 and none for DS-TWO', !/DS-TWO/.test(stale.stdout), stale.stdout);

  // The on-demand run for that element, with the fixture install and build.
  const started = Date.now();
  const r = cp.spawnSync('sh', [JOB, 'ondemand'], {
    cwd: root, encoding: 'utf8',
    env: Object.assign({}, process.env, {
      UI_WEB_ONDEMAND_ELEMENTS: 'DS-ONE', UI_WEB_INSTALL: 'sh tools/install.sh', UI_WEB_STORYBOOK_BUILD: 'sh tools/build.sh',
      UI_WEB_IMAGE: image, CI_JOB_IMAGE: '', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '',
    }),
  });
  const wall = ((Date.now() - started) / 1000).toFixed(1);
  const lines = r.stdout.trim().split('\n');
  eq('UI-WEB-147 the on-demand run for the changed element is red with the same finding as the full compare (exit 1)', 1, r.status);
  check('UI-WEB-147 it names STALE-BASELINE for DS-ONE', lines.some((l) => /^STALE-BASELINE DS-ONE default\b/.test(l)), r.stdout);
  eq('UI-WEB-140 UI-WEB-147 it printed a timing line for the install, the build and the render, in that order', 'install build render', lines.filter((l) => /^ui-web-screenshots-ondemand: phase /.test(l)).map((l) => l.split(' ')[2]).join(' '));
  // Only the named element has a file in the output.
  const out = path.join(root, 'ui-web-screenshots');
  const outFiles = fs.readdirSync(out, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(out, path.join(e.parentPath, e.name)).split(path.sep).join('/')).sort();
  eq('UI-WEB-147 the output holds the list, the proposed baseline of DS-ONE and the difference image of its stale baseline, and nothing of the other element', 'DS-ONE/default.png diff/DS-ONE/default.png elements.txt', outFiles.join(' '));
  check('UI-WEB-147 the other element has no file in the output', !outFiles.some((p) => p.includes('DS-TWO')), outFiles.join(' '));
  check('UI-WEB-147 the proposed baseline of DS-ONE is the rendering of its changed sample, not the committed baseline', !png(root, 'ui-web-screenshots/DS-ONE/default.png').equals(png(root, baselineRel('one'))));

  // The Designer commits the proposed baseline unchanged; the next full compare is clean for every element.
  fs.copyFileSync(path.join(out, 'DS-ONE', 'default.png'), path.join(root, ...baselineRel('one').split('/')));
  const after = compareAll(root, 'out-after');
  eq('UI-WEB-141 UI-WEB-147 with the proposed baseline copied unchanged, a full compare exits 0', 0, after.status);
  check('UI-WEB-141 UI-WEB-147 it prints no STALE-BASELINE and no MISSING-BASELINE', !/STALE-BASELINE|MISSING-BASELINE/.test(after.stdout), after.stdout);

  // For the log of the CI job: the measured phases of the on-demand run and the full compare of the same fixture.
  const phases = lines.filter((l) => /phase /.test(l)).map((l) => l.replace('ui-web-screenshots-ondemand: phase ', '')).join(', ');
  process.stdout.write(`TIMING on-demand run for 1 element (fixture install and build, real Chromium): ${phases}; script wall time ${wall}s\n`);
  process.stdout.write(`TIMING full compare of the fixture palette (2 elements, real Chromium, no install and no build): ${after.seconds}s\n`);

  finish('the on-demand run with the real Chromium on a fixture palette: after a sample changed, the full compare is STALE-BASELINE for that element only, the on-demand run renders only the named element and proposes its baseline, and committed unchanged it makes the next full compare clean');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
