// ui-a11y-core.cjs — the accessibility gate of the platform layers that render in a browser: axe-core on the states of
// the elements of a run and on the listed screens of the application, and a keyboard walk of each. One implementation for
// stack/ui-web (facts UI-WA-1..26) and stack/ui-react-native (UI-RNA-1..31); each layer's `*-a11y.cjs` is a few lines that
// pass its profile to `bind`. Not a command: it is required. The specification of record is those fact sets; where
// this file and that contract differ, the contract wins.
//
//   <script> scan --elements <file> --out <dir> [--storybook <dir>] [--root <dir>]
//   <script> self-test
//
// scan       <file> is the output of the layer's screenshot `select`. Each element of it is checked in the story of each
//            state, then every screen of `screens` in the layer's config at the base URL the profile reads. Prints one
//            finding per line, sorted in byte order, and exits 1; with none it prints `<name>: OK (<N> states)`. --out
//            receives the raw axe result of every state.
// self-test  runs the same checks on a broken and a clean fixture and on three screens and fails unless the findings are
//            exactly the expected ones.
// Exit: 0 clean; 1 findings or a failed run (the browser cannot start, a story fails to render, no readable
// index.json); 2 usage error or bad config. No option and no variable skips a check or substitutes a browser:
// `runScan` takes its browser driver as a parameter for the tests of the layer, and the command line never
// passes one.
//
// The profile of a layer: { name, screenshotsName, ConfigError, loadConfig(root) -> {baselines, viewport, screens},
// rootAttr, storyAttrs: {ds, state}, appUrlVar, appUrl() } — `name` is the script's name (the prefix of every line it
// prints), `screenshotsName` the name of the layer's screenshot script (whose `skipped` line an empty run starts with),
// `rootAttr` the attribute that tags the root element of a story (`data-ds` for the web, `data-testid` for React
// Native), `storyAttrs` the two attributes of <body> that carry a story's `ds` and `state`, `appUrlVar` the name of the
// variable that holds the base URL of the application and `appUrl()` its value.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const core = require('./ui-screenshots-core.cjs');
const { UsageError, cmp } = require('./ui-linkage.cjs');
const { isInside } = require('./ui-files.cjs');
const png = require('./ui-png.cjs');
const browserLib = require('./ui-browser.cjs');
const fixtures = require('./ui-a11y-fixtures.cjs');

// UI-WA-6: exactly these rule tags; best-practice and experimental rules are not run.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MAX_TABS = 200;
const FOCUS_MARGIN = 8;
const STEP_TIMEOUT_MS = 10000;
const STORY_TIMEOUT_MS = 60000;
const BLOCKED_FILE = 'blocked-requests.txt';
const CUT_OFF_FILE = 'walk-cut-off.txt';
const SELF_TEST_VIEWPORT = { width: 1280, height: 800 };

class AxeError extends browserLib.BrowserError {}

// ---------------------------------------------------------------------------
// In-page agent (UI-WA-9..11). Runs in the browser: it must stay self-contained (Playwright sends its source).
// ---------------------------------------------------------------------------

function installAgent({ mark, temp }) {
  const INTERACTIVE_ROLES = ['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'textbox', 'searchbox', 'combobox', 'slider', 'spinbutton', 'treeitem'];
  const SELECTOR = ['a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea', 'summary', '[tabindex]', '[contenteditable]:not([contenteditable="false"])']
    .concat(INTERACTIVE_ROLES.map((r) => `[role~="${r}"]`)).join(',');
  const known = [];
  const idOf = (el) => {
    let i = known.indexOf(el);
    if (i < 0) { known.push(el); i = known.length - 1; }
    return i;
  };
  const rootEl = () => (mark ? document.querySelector(`[${mark}]`) : document.body);
  // The temporary element of reset() is not counted, so it never shifts a path.
  const stepOf = (el) => {
    if (el === document.body) return 'body';
    const tag = el.localName;
    if (el.id) return `${tag}#${el.id}`;
    const siblings = Array.from(el.parentNode.children).filter((c) => !c.hasAttribute(temp));
    return `${tag}:nth-child(${siblings.indexOf(el) + 1})`;
  };
  const targetOf = (el) => {
    const root = rootEl();
    const chain = [];
    for (let n = el; n !== null; n = n.parentElement) {
      chain.unshift(n);
      if (n === root) break;
    }
    return chain.map(stepOf).join(' > ');
  };
  const rendered = (el) => el.getClientRects().length > 0 && window.getComputedStyle(el).visibility === 'visible';
  const interactiveNow = (el) => {
    if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true' || el.closest('[inert]') !== null) return false;
    const tabindex = el.getAttribute('tabindex');
    if (tabindex !== null && Number.parseInt(tabindex, 10) < 0) return false;
    // Only the first summary of a details element is its toggle.
    if (el.localName === 'summary' && !(el.parentElement && el.parentElement.localName === 'details' && el.parentElement.querySelector(':scope > summary') === el)) return false;
    return rendered(el);
  };
  window.__uiA11y = {
    // Focus at the document start: a click of a step moves the starting point of sequential navigation, so a
    // temporary element at the start of the body takes focus and goes away, leaving the point at the start.
    reset() {
      window.scrollTo(0, 0);
      const t = document.createElement('span');
      t.setAttribute('tabindex', '-1');
      t.setAttribute(temp, '');
      document.body.insertBefore(t, document.body.firstChild);
      t.focus({ preventScroll: true });
      t.remove();
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    },
    interactive() {
      const root = rootEl();
      const all = Array.from(root.querySelectorAll(SELECTOR));
      if (root !== document.body && root.matches(SELECTOR)) all.unshift(root);
      return all.filter(interactiveNow).map((el) => ({
        id: idOf(el),
        target: targetOf(el),
        // A radio button counts as reached when any radio button of its group is (UI-WA-9).
        group: el.localName === 'input' && el.type === 'radio' && el.name !== '' ? `${el.form ? Array.from(document.forms).indexOf(el.form) : -1}|${el.name}` : null,
      }));
    },
    snapshot() {
      const a = document.activeElement;
      if (!a || a === document.body || a === document.documentElement) return { kind: 'body' };
      const root = rootEl();
      if (!root.contains(a)) return { kind: 'outside' };
      const r = a.getBoundingClientRect();
      return { kind: 'inside', id: idOf(a), target: targetOf(a), box: { x: r.left, y: r.top, width: r.width, height: r.height } };
    },
    blur() { if (document.activeElement) document.activeElement.blur(); },
    refocus(id) { known[id].focus({ preventScroll: true }); },
  };
}

const nextFrame = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));

// UI-WA-9..11: presses Tab from the document start and judges each element focus lands on. Returns the targets of
// the interactive elements never reached, of the elements reached without a visible focus, and of the trap.
async function walk(p, page, viewport, rootMark) {
  await page.evaluate(installAgent, { mark: rootMark, temp: `data-${p.name}-temp` });
  await page.evaluate(() => window.__uiA11y.reset());
  const interactive = await page.evaluate(() => window.__uiA11y.interactive());
  const visited = new Set();
  const notVisible = [];
  let presses = 0;
  let released = false;
  let trap = null;

  const tab = async () => {
    await page.keyboard.press('Tab');
    await nextFrame(page);
    presses++;
    return page.evaluate(() => window.__uiA11y.snapshot());
  };
  // UI-WA-10: the box extended by 8 px, captured focused and again blurred; equal pixels mean no visible focus.
  const judgeFocus = async (snap) => {
    const b = snap.box;
    const x = Math.max(0, Math.floor(b.x - FOCUS_MARGIN));
    const y = Math.max(0, Math.floor(b.y - FOCUS_MARGIN));
    const x2 = Math.min(viewport.width, Math.ceil(b.x + b.width + FOCUS_MARGIN));
    const y2 = Math.min(viewport.height, Math.ceil(b.y + b.height + FOCUS_MARGIN));
    if (x2 <= x || y2 <= y) { notVisible.push(snap.target); return; }
    const shot = () => page.screenshot({ clip: { x, y, width: x2 - x, height: y2 - y }, animations: 'disabled', caret: 'hide', type: 'png' });
    const focused = await shot();
    await page.evaluate(() => window.__uiA11y.blur());
    const blurred = await shot();
    await page.evaluate((id) => window.__uiA11y.refocus(id), snap.id);
    if (png.same(focused, blurred)) notVisible.push(snap.target);
  };
  // UI-WA-11: one Escape and one Tab before a trap is reported.
  const release = async () => {
    released = true;
    await page.keyboard.press('Escape');
    return tab();
  };

  let capped = false;
  for (;;) {
    if (presses >= MAX_TABS) {
      // UI-WA-11: 200 presses that all landed on new elements are a walk cut off, not a trap.
      capped = true;
      break;
    }
    let snap = await tab();
    if (snap.kind !== 'inside') break;
    if (visited.has(snap.id)) {
      if (released) { trap = snap.target; break; }
      snap = await release();
      if (snap.kind !== 'inside') break;
      if (visited.has(snap.id)) { trap = snap.target; break; }
    }
    visited.add(snap.id);
    await judgeFocus(snap);
  }

  const reachedGroups = new Set(interactive.filter((e) => e.group !== null && visited.has(e.id)).map((e) => e.group));
  // UI-WA-10, UI-WA-11: a walk cut off at its cap did not walk the elements after it, so none is reported unreachable.
  const unreachable = capped ? [] : interactive.filter((e) => !visited.has(e.id) && !(e.group !== null && reachedGroups.has(e.group))).map((e) => e.target);
  // cutOff: the number of elements reached when the walk was cut off at the cap, else null (UI-WA-26).
  return { unreachable, notVisible, trap, cutOff: capped ? visited.size : null };
}

// ---------------------------------------------------------------------------
// The checks of one open page (UI-WA-6, UI-WA-9)
// ---------------------------------------------------------------------------

function loadAxeBuilder() {
  const attempts = [() => require('@axe-core/playwright'), () => require(require.resolve('@axe-core/playwright', { paths: [process.cwd()] }))];
  let last = null;
  for (const attempt of attempts) {
    try { return attempt().AxeBuilder; } catch (e) { last = e; }
  }
  throw new AxeError(`the accessibility scan cannot start: @axe-core/playwright is not installed (${last.code || last.message}); install @axe-core/playwright and axe-core at the versions of the table in the README of the layer`);
}

const targetText = (target) => target.map((t) => (Array.isArray(t) ? t.join(' ') : String(t))).join(' >> ');

// Runs axe and the keyboard walk on the page. `rootMark` is the attribute that tags the root element
// of a story; null stands for the whole document of a screen.
async function checkOpenPage(p, page, viewport, rootMark) {
  const AxeBuilder = loadAxeBuilder();
  let builder = new AxeBuilder({ page }).withTags(TAGS);
  if (rootMark !== null) builder = builder.include(`[${rootMark}]`);
  const raw = await builder.analyze();
  const violations = [];
  for (const v of raw.violations) for (const node of v.nodes) violations.push({ rule: v.id, target: targetText(node.target) });
  const keyboard = await walk(p, page, viewport, rootMark);
  return { violations, raw, keyboard };
}

// ---------------------------------------------------------------------------
// The default driver: headless Chromium (UI-WA-6, UI-WA-19)
// ---------------------------------------------------------------------------

// A driver is { openStory(storyId) -> {ds, state}, checkStory(ds) -> result|null, checkUrl(url, ds) -> result|null,
// checkScreen(baseUrl, screen) -> {failed}|result, close() }; a result is {violations: [{rule, target}], raw,
// keyboard: {unreachable, notVisible, trap}}; takeBlocked() -> [{url, where}], the requests aborted since the last call
// (UI-WA-24). `runScan` knows nothing else about the browser.
// appOrigin: the origin of the application's base URL, or null; its requests are allowed besides 127.0.0.1 and the local schemes.
async function createDriver(p, { viewport, storybookDir, appOrigin }) {
  const rootMarkAttr = `data-${p.name}-root`;
  const browser = await browserLib.launch();
  let server = null;
  try {
    // Every aborted request is kept with the state it was made for; the label of a story is completed once its
    // parameters are read.
    let label = { text: 'startup' };
    let blocked = [];
    const context = await browserLib.newContext(browser, viewport, {
      allowOrigin: appOrigin || null,
      onBlocked: (url) => blocked.push({ url, label }),
    });
    const page = await context.newPage();
    const checkRoot = async (ds) => {
      const root = await browserLib.findRoot(page, ds, p.rootAttr);
      if (root === null) return null;
      await root.evaluate((el, mark) => el.setAttribute(mark, ''), rootMarkAttr);
      return checkOpenPage(p, page, viewport, rootMarkAttr);
    };
    const settleStep = async () => {
      try { await page.waitForLoadState('load', { timeout: STEP_TIMEOUT_MS }); } catch (_) { /* the page did not navigate */ }
      await browserLib.settle(page);
      await nextFrame(page);
    };
    return {
      async openStory(storyId) {
        if (server === null) server = await browserLib.serveStatic(storybookDir);
        label = { text: `story ${storyId}` };
        await page.goto(`${server.url}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`);
        // Storybook marks the body when the story is shown or when it failed to render.
        await page.waitForSelector('body.sb-show-main, body.sb-show-errordisplay', { state: 'attached', timeout: STORY_TIMEOUT_MS });
        if ((await page.$('body.sb-show-errordisplay')) !== null) throw new browserLib.BrowserError(`the story ${storyId} failed to render`);
        await browserLib.settle(page, { hideToggle: true });
        const params = await page.evaluate((attrs) => ({
          ds: document.body.getAttribute(attrs.ds),
          state: document.body.getAttribute(attrs.state),
        }), p.storyAttrs);
        if (params.ds && params.state) label.text = `${params.ds} ${params.state}`;
        return params.ds && params.state ? params : { ds: null, state: null };
      },
      checkStory: checkRoot,
      async checkUrl(url, ds) {
        label = { text: `self-test ${ds}` };
        await page.goto(url);
        await browserLib.settle(page, { hideToggle: true });
        return checkRoot(ds);
      },
      async checkScreen(baseUrl, screen) {
        label = { text: `screen ${screen.id}` };
        let response;
        try {
          response = await page.goto(`${baseUrl}${screen.path}`, { waitUntil: 'load' });
        } catch (e) {
          // No answer at all is a failed run, not a status: the application is not what the config says it is.
          throw new browserLib.BrowserError(`the screen ${screen.id} cannot be opened at ${baseUrl}${screen.path}: ${String(e.message).split('\n')[0]}`);
        }
        if (response !== null && response.status() >= 400) return { failed: `status ${response.status()}` };
        await browserLib.settle(page);
        for (let i = 0; i < screen.steps.length; i++) {
          const step = screen.steps[i];
          try {
            if ('click' in step) {
              const target = page.locator(step.click).first();
              await target.waitFor({ state: 'visible', timeout: STEP_TIMEOUT_MS });
              await target.click({ timeout: STEP_TIMEOUT_MS });
            } else {
              await page.keyboard.press(step.press);
            }
          } catch (_) {
            return { failed: `step ${i + 1}` };
          }
          await settleStep();
        }
        return checkOpenPage(p, page, viewport, null);
      },
      takeBlocked() {
        const taken = blocked.map((b) => ({ url: b.url, where: b.label.text }));
        blocked = [];
        return taken;
      },
      async close() {
        if (server !== null) await server.close();
        await browser.close();
      },
    };
  } catch (e) {
    await browser.close();
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Finding lines (UI-WA-7, UI-WA-20)
// ---------------------------------------------------------------------------

// `where` is `<component> <ID> <state>` for a story and `- screen <id>` for a screen.
function resultLines(where, result) {
  const lines = [];
  for (const v of result.violations) lines.push(`AXE ${where} ${v.rule} ${v.target}`);
  for (const t of result.keyboard.unreachable) lines.push(`KEYBOARD-UNREACHABLE ${where} ${t}`);
  for (const t of result.keyboard.notVisible) lines.push(`KEYBOARD-FOCUS-NOT-VISIBLE ${where} ${t}`);
  if (result.keyboard.trap !== null) lines.push(`KEYBOARD-TRAP ${where} ${result.keyboard.trap}`);
  return lines;
}

const sortedUnique = (lines) => [...new Set(lines)].sort(cmp);

// ---------------------------------------------------------------------------
// scan (UI-WA-2, UI-WA-7, UI-WA-19..21)
// ---------------------------------------------------------------------------

function readIds(p, file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { throw new UsageError(`--elements ${JSON.stringify(file)} is unreadable: ${e.message}`); }
  // The list of a run with no element is the single skipped line of select (UI-WA-4): screens may still run.
  if (text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '').every((l) => l === `${p.screenshotsName}: skipped (no affected element)`)) return [];
  return core.readElements(file);
}

function artifactFile(outDir, parts) {
  return path.join(outDir, 'axe', ...parts);
}

// Returns {lines, count}: the sorted finding lines and the number of states (stories and screens) checked.
async function runScan(p, o, createDriverFn) {
  const cfg = p.loadConfig(o.root);
  const outDir = path.resolve(o.out);
  if (isInside(path.join(o.root, ...cfg.baselines.split('/')), outDir)) {
    throw new UsageError(`--out ${JSON.stringify(o.out)} is inside the baselines directory ${cfg.baselines}; the check never writes a baseline`);
  }
  const ids = readIds(p, path.resolve(o.elements));
  const findings = [];
  const cutOffs = [];
  let count = 0;
  // UI-WA-24: the origin of the application is allowed in every page the gate opens, screens listed or not.
  const baseUrl = (p.appUrl() || '').replace(/\/+$/, '');
  let appOrigin = null;
  if (baseUrl !== '') {
    try { appOrigin = new URL(baseUrl).origin; } catch (_) { throw new UsageError(`${p.appUrlVar} ${JSON.stringify(baseUrl)} is not a URL`); }
  }
  if (cfg.screens.length > 0) {
    if (baseUrl === '') throw new UsageError(`screens are listed in the config but ${p.appUrlVar} is not set; it is the base URL of the application`);
  }
  let project = null;
  if (ids.length > 0) {
    project = core.loadProject(o.root);
    for (const id of ids) if (!project.palette.has(id)) throw new UsageError(`--elements: ${id} is not an element of the palette`);
  }

  const driver = await createDriverFn({ viewport: cfg.viewport, storybookDir: path.resolve(o.root, o.storybook), root: o.root, appOrigin });
  try {
    if (ids.length > 0) {
      const { map, palette } = project;
      const wanted = new Set(ids);
      // The story files of the components that declare an element of the run, each story opened once.
      const covered = new Set();
      const components = new Set();
      for (const id of ids) for (const c of (map.elements[id] || { components: [] }).components) components.add(c);
      const index = components.size > 0 ? core.readStoryIndex(path.resolve(o.root, o.storybook)) : [];
      for (const component of [...components].sort(cmp)) {
        for (const story of core.storyFilesOf(component, index)) {
          const params = await driver.openStory(story.id);
          if (!params.ds || !wanted.has(params.ds)) continue;
          if (!map.elements[params.ds].components.includes(component)) continue;
          if (!palette.get(params.ds).states.some((s) => s.name === params.state)) continue;
          covered.add(`${component}\n${params.ds}\n${params.state}`);
          const result = await driver.checkStory(params.ds);
          if (result === null) { findings.push(`NO-ROOT ${story.importPath} ${params.ds} ${params.state}`); continue; }
          count++;
          findings.push(...resultLines(`${component} ${params.ds} ${params.state}`, result));
          if (result.keyboard.cutOff !== null && result.keyboard.cutOff !== undefined) cutOffs.push(`${params.ds} ${params.state} ${result.keyboard.cutOff}`);
          core.write(artifactFile(outDir, [...component.split('/'), params.ds, `${params.state}.json`]), JSON.stringify(result.raw, null, 2));
        }
      }
      for (const id of ids) {
        for (const state of palette.get(id).states) {
          for (const component of (map.elements[id] || { components: [] }).components) {
            if (!covered.has(`${component}\n${id}\n${state.name}`)) findings.push(`MISSING-STORY ${component} ${id} ${state.name}`);
          }
        }
      }
    }
    for (const screen of cfg.screens) {
      count++;
      const result = await driver.checkScreen(baseUrl, screen);
      if (result.failed !== undefined) { findings.push(`SCREEN-FAILED - screen ${screen.id} ${result.failed}`); continue; }
      findings.push(...resultLines(`- screen ${screen.id}`, result));
      if (result.keyboard.cutOff !== null && result.keyboard.cutOff !== undefined) cutOffs.push(`screen ${screen.id} ${result.keyboard.cutOff}`);
      core.write(artifactFile(outDir, ['screens', `${screen.id}.json`]), JSON.stringify(result.raw, null, 2));
    }
    // UI-WA-24: the aborted requests are part of the artifact, one line each: <url> <where>.
    const blocked = typeof driver.takeBlocked === 'function' ? driver.takeBlocked() : [];
    core.write(path.join(outDir, BLOCKED_FILE), sortedUnique(blocked.map((b) => `${b.url} ${b.where}`)).map((l) => `${l}\n`).join(''));
    // UI-WA-26: a walk cut off at the cap is no finding but never silent; the file exists only when one was.
    fs.rmSync(path.join(outDir, CUT_OFF_FILE), { force: true });
    if (cutOffs.length > 0) core.write(path.join(outDir, CUT_OFF_FILE), sortedUnique(cutOffs).map((l) => `${l}\n`).join(''));
  } finally {
    await driver.close();
  }
  return { lines: sortedUnique(findings), count };
}

// UI-WA-7: the findings, one per line, with exit 1; with none the single OK line.
function renderScan(p, { lines, count }) {
  if (lines.length > 0) return { text: lines.join('\n') + '\n', status: 1 };
  return { text: `${p.name}: OK (${count} states)\n`, status: 0 };
}

async function cmdScan(p, o) {
  const out = renderScan(p, await runScan(p, o, (opts) => createDriver(p, opts)));
  process.stdout.write(out.text);
  return out.status;
}

// ---------------------------------------------------------------------------
// self-test (UI-WA-12, UI-WA-22)
// ---------------------------------------------------------------------------

// The expected findings, as `<kind> <rule id>` signatures (the rule id for AXE, the kind alone otherwise).
const EXPECTED = {
  'broken element': ['AXE image-alt', 'KEYBOARD-FOCUS-NOT-VISIBLE', 'KEYBOARD-TRAP', 'KEYBOARD-UNREACHABLE'],
  'clean element': [],
  'broken screen': ['AXE button-name'],
  'clean screen': [],
  'screen with a step that matches nothing': ['SCREEN-FAILED step 1'],
};

// The rule id is the fifth field of an AXE line, for a story and for a screen alike.
const signature = (line) => {
  const f = line.split(' ');
  return f[0] === 'AXE' ? `AXE ${f[4]}` : f[0];
};

async function cmdSelfTest(p) {
  // The browser first: a machine that cannot start one leaves no scratch directory behind.
  const driver = await createDriver(p, { viewport: SELF_TEST_VIEWPORT, storybookDir: os.tmpdir() });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${p.name}-selftest-`));
  let server = null;
  const got = {};
  try {
    for (const [name, content] of Object.entries(fixtures.files(p.rootAttr))) fs.writeFileSync(path.join(dir, name), content);
    const element = async (label, file, ds) => {
      const result = await driver.checkUrl(pathToFileURL(path.join(dir, file)).href, ds);
      got[label] = result === null ? ['NO-ROOT'] : resultLines(`self-test ${ds} default`, result).map(signature);
    };
    await element('broken element', 'broken.html', 'DS-A11Y-BROKEN');
    await element('clean element', 'clean.html', 'DS-A11Y-CLEAN');
    server = await browserLib.serveStatic(dir);
    const screen = async (label, id, file, steps) => {
      const result = await driver.checkScreen(server.url, { id, path: `/${file}`, steps });
      got[label] = result.failed !== undefined ? [`SCREEN-FAILED ${result.failed}`] : resultLines(`- screen ${id}`, result).map(signature);
    };
    await screen('broken screen', 'broken', 'screen-broken.html', [{ click: '#reveal' }]);
    await screen('clean screen', 'clean', 'screen-clean.html', []);
    await screen('screen with a step that matches nothing', 'missing-step', 'screen-clean.html', [{ click: '#nothing-matches-this' }]);
  } finally {
    if (server !== null) await server.close();
    await driver.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const problems = [];
  for (const [label, expected] of Object.entries(EXPECTED)) {
    const actual = (got[label] || []).slice().sort(cmp);
    if (actual.join('\n') !== expected.slice().sort(cmp).join('\n')) {
      problems.push(`${p.name}: self-test ${label}: expected [${expected.join(', ')}], got [${actual.join(', ')}]`);
    }
  }
  if (problems.length > 0) {
    process.stdout.write(problems.join('\n') + '\n');
    return 1;
  }
  process.stdout.write(`${p.name}: self-test OK\n`);
  return 0;
}

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const o = { command: null, root: process.cwd(), elements: null, out: null, storybook: 'storybook-static' };
  const value = (i, name) => {
    if (i + 1 >= argv.length) throw new UsageError(`option ${name} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') o.root = path.resolve(value(i++, a));
    else if (a === '--elements') o.elements = value(i++, a);
    else if (a === '--out') o.out = value(i++, a);
    else if (a === '--storybook') o.storybook = value(i++, a);
    else if (a.startsWith('-')) throw new UsageError(`unknown option ${a}`);
    else if (o.command === null) o.command = a;
    else throw new UsageError(`unexpected argument ${JSON.stringify(a)}`);
  }
  if (o.command !== 'scan' && o.command !== 'self-test') throw new UsageError(`missing or unknown command ${JSON.stringify(o.command)} (one of: scan, self-test)`);
  if (!fs.existsSync(o.root) || !fs.statSync(o.root).isDirectory()) throw new UsageError(`--root ${JSON.stringify(o.root)} is not a directory`);
  if (o.command === 'scan') {
    if (o.elements === null) throw new UsageError('scan needs --elements <file> (the output of select)');
    if (o.out === null) throw new UsageError('scan needs --out <dir>');
  } else if (o.elements !== null || o.out !== null) {
    throw new UsageError('self-test takes no options');
  }
  return o;
}

async function main(p) {
  try {
    const o = parseArgs(process.argv.slice(2));
    process.exitCode = o.command === 'scan' ? await cmdScan(p, o) : await cmdSelfTest(p);
  } catch (e) {
    if (e instanceof UsageError || e instanceof p.ConfigError) {
      process.stderr.write(`${p.name}: ${e.message}\n`);
      process.exitCode = 2;
    } else if (e instanceof core.FailError || e instanceof browserLib.BrowserError) {
      process.stderr.write(e.message.split('\n').map((l) => `${p.name}: ${l}\n`).join(''));
      process.exitCode = 1;
    } else {
      throw e;
    }
  }
}

// The commands of a layer, bound to its profile; `main` runs the command line.
function bind(p) {
  return {
    runScan: (o, createDriverFn) => runScan(p, o, createDriverFn),
    renderScan: (result) => renderScan(p, result),
    main: () => main(p),
    resultLines, signature, TAGS, MAX_TABS,
  };
}

module.exports = { bind, resultLines, signature, TAGS, MAX_TABS };
