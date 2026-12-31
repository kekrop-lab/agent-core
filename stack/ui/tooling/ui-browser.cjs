// ui-browser.cjs — the one place that drives the headless browser, shared by the platform layers that
// screenshot in a browser (stack/ui-web: facts UI-WEB-20, UI-WEB-21, UI-WEB-27, UI-WEB-28, UI-WEB-65; stack/ui-react-native:
// UI-RN-19). Playwright and its Chromium build are a dependency of the layer, installed with the versions of
// the table in its README; this module loads them when a browser is needed and nowhere else, so every other
// script runs on Node core only. Not a command: it is required.

'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { AsyncLocalStorage } = require('async_hooks');
const vm = require('vm');
const { pathToFileURL } = require('url');

class BrowserError extends Error {}

const INSTALL_HINT = 'install it as the README of the layer describes: npm install --save-dev playwright@<version of the table>, then npx playwright install chromium';

// Animations and transitions off and the caret transparent, injected into every page; the screenshot
// options repeat it for the engine's own animations. The rules text lives once, in ui-determinism.js (the browser module a
// Storybook preview imports, UI-WEB-89); it is read as text and run in an empty context instead of require()d, because the
// package scope of a consumer may make a .js file an ES module.
const DETERMINISM_CSS = (() => {
  // Fail at load, never later: an unreadable file or a module that exports no rules text would otherwise reach settle() as the
  // literal "undefined" and every capture would run without the determinism rules, silently.
  const file = path.join(__dirname, 'ui-determinism.js');
  const sandbox = { module: { exports: {} } };
  try {
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox);
  } catch (e) {
    throw new BrowserError(`the determinism rules cannot be read from ui-determinism.js (${file}): ${String(e.message).split('\n')[0]}`);
  }
  const css = sandbox.module.exports && sandbox.module.exports.DETERMINISM_CSS;
  if (typeof css !== 'string' || css.length === 0) {
    throw new BrowserError(`ui-determinism.js (${file}) must export DETERMINISM_CSS as a non-empty string, got ${typeof css}`);
  }
  return css;
})();

// The longest one settle() waits for images, those of the <img> elements and those a stylesheet draws (mask-image,
// -webkit-mask-image, background-image) together. A file served by the local server or read from disk loads in well under a second;
// 5 s leaves room for a slow CI runner and a large icon set yet stays far below the per-test timeout and the 10 s a screen has to
// settle, so an image whose server never answers costs a few seconds, not the run. On expiry the wait ends like a failed image: the
// capture goes ahead without it.
const IMAGE_WAIT_MS = 5000;

// The longest a Storybook story page may take to show its root; defined once here so every renderer shares the same ceiling.
const STORY_TIMEOUT_MS = 60000;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.ico': 'image/x-icon',
  '.map': 'application/json', '.txt': 'text/plain; charset=utf-8',
};

function loadPlaywright() {
  const attempts = [() => require('playwright'), () => require(require.resolve('playwright', { paths: [require('./ui-root.cjs').packageLookupDir()] }))];
  let last = null;
  for (const attempt of attempts) {
    try { return attempt(); } catch (e) { last = e; }
  }
  throw new BrowserError(`the browser cannot start: Playwright is not installed (${last.code || last.message}); ${INSTALL_HINT}`);
}

// GPU rasterization and partial raster off: with them on, the anti-aliasing of rounded edges differed between fresh launches in
// some CI jobs (2 images, channel delta 2, 6 pixels in 2 of 3 jobs). With exactly these two switches the capture was 1 image
// over 30 fresh launches in every one of those jobs (Task #1106, jobs 171309, 171330, 171331); the other candidates did not
// remove it. The regression test is tests/ui-browser-render-determinism.test.sh.
const DETERMINISM_ARGS = ['--disable-gpu-rasterization', '--disable-partial-raster'];

// UI-WA-118, UI-WEB-700: a browser, or a page process of one, that went away without the run closing it. One flag for the process: a run
// starts with `resetLost`, and nothing of it that was open when the flag rose is judged or kept.
class LostError extends BrowserError {}
let lost = false;
// Whether this run has a browser at all: without one there is no event to wait for.
let watching = false;
// A call of the driver that was running while the browser or a page was lost may never settle; the run is then given up after this long.
const ABANDON_MS = 10000;
let abandon = null;
let abandoned = false;
let onLost = [];
const resetLost = () => { lost = false; watching = false; abandoned = false; onLost = []; };
const browserLost = () => lost;
const abandonedRun = () => abandoned;
function markLost() {
  if (lost) return;
  lost = true;
  onLost.splice(0).forEach((then) => then());
}

// `work`, or nothing once it has not settled ABANDON_MS after the browser was lost. Without this a call that never settles leaves a
// process with nothing to wait for, which ends with exit 0.
function unlessLost(work) {
  return new Promise((resolve, reject) => {
    const give = () => { abandon = setTimeout(() => { abandoned = true; resolve(); }, ABANDON_MS); };
    if (lost) give(); else onLost.push(give);
    const done = () => { clearTimeout(abandon); onLost = []; };
    work.then((value) => { done(); resolve(value); }, (e) => { done(); reject(e); });
  });
}
// How long a failure waits for the event that says why: the call that lost its page may be rejected before it arrives.
const LOST_WAIT_MS = 500;

// Throws LostError once the browser is lost. `failed` is true after a call that failed or gave a failed result.
async function stopIfLost(failed = false) {
  for (const until = Date.now() + LOST_WAIT_MS; failed && watching && !lost && Date.now() < until;) await new Promise((resolve) => setTimeout(resolve, 20));
  if (lost) throw new LostError('the browser was lost');
}

function watchBrowser(browser) {
  // A stand-in of a test has no events.
  if (typeof browser.on !== 'function') return browser;
  watching = true;
  let closing = false;
  const close = browser.close.bind(browser);
  browser.close = (...args) => { closing = true; return close(...args); };
  browser.on('disconnected', () => { if (!closing) markLost(); });
  return browser;
}

async function launch() {
  const playwright = loadPlaywright();
  // Under a run record (the CI jobs) a signal ends this process as any other, so the job script sees it: the handlers of the library
  // would close the browser and leave the run to fail as one that lost it. The browser ends with the pipe to it.
  const signals = process.env.UI_RUN_RECORD ? { handleSIGHUP: false, handleSIGINT: false, handleSIGTERM: false } : {};
  try {
    return watchBrowser(await playwright.chromium.launch({ headless: true, args: DETERMINISM_ARGS, ...signals }));
  } catch (e) {
    throw new BrowserError(`the browser cannot start: ${String(e.message).split('\n')[0]}; ${INSTALL_HINT}`);
  }
}

// A browser context at the viewport, device scale factor 1, with every request but file://, the local
// server, data: and blob: refused: a page that reaches for the network would render differently on a
// machine that has none.
// options (optional, the default is unchanged): allowOrigin, one more origin (scheme, host and port, e.g. the application
// under test) whose requests are allowed; onBlocked(url), called with the URL of each request that is aborted.
async function newContext(browser, viewport, options) {
  const o = options || {};
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  if (typeof context.on === 'function') context.on('page', (page) => page.on('crash', markLost));
  await context.route('**/*', (route) => {
    const url = route.request().url();
    let origin = null;
    if (o.allowOrigin) {
      try { origin = new URL(url).origin; } catch (_) { /* not a URL: blocked below */ }
    }
    if (/^(?:file:|data:|blob:|about:|http:\/\/127\.0\.0\.1[:/])/.test(url) || (origin !== null && origin === o.allowOrigin)) {
      route.continue();
    } else {
      if (o.onBlocked) o.onBlocked(url);
      route.abort();
    }
  });
  return context;
}

// ---- a page that froze (UI-LAY-18, UI-LAY-19) -------------------------------------------------------------------------------
// One place for the limit of a call to a page: `limitPage` wraps the calls of a page and of everything it gives (frames, handles,
// locators, the keyboard, its context), so a script calls them as before. It is here, and not with the second attempt
// (ui-open.cjs), because the pool of pages and the waits of this module need it.

// A state whose page did not open in time (UI-LAY-15). `word` is the cause word of its finding line.
class NotOpenedError extends BrowserError {
  get word() { return 'open'; }
}

// UI-LAY-18: a page gave no answer to one call. A kind of the above: it takes the same second attempt, finding line and stop.
class FrozenError extends NotOpenedError {
  get word() { return 'frozen'; }
}

// The calls that have no limit of their own and get the one given. Not here: navigation and every `wait*`, `click` and `fill`,
// which are given a timeout by the caller and have an outcome of their own.
const LIMITED_CALLS = ['evaluate', 'evaluateHandle', 'evaluateAll', '$', '$$', '$eval', '$$eval', 'screenshot', 'setViewportSize',
  'addStyleTag', 'addScriptTag', 'addInitScript', 'setContent', 'content', 'title', 'emulateMedia',
  'press', 'type', 'insertText', 'down', 'up', 'move', 'wheel', 'hover', 'focus', 'blur', 'check', 'uncheck', 'selectOption', 'dispatchEvent',
  'getAttribute', 'textContent', 'innerText', 'innerHTML', 'inputValue', 'isVisible', 'isHidden', 'isChecked', 'isEnabled', 'isDisabled',
  'isEditable', 'count', 'all', 'allTextContents', 'allInnerTexts', 'boundingBox', 'scrollIntoViewIfNeeded',
  'frameElement', 'contentFrame', 'ownerFrame', 'elementHandle', 'elementHandles', 'jsonValue', 'getProperty', 'getProperties'];
// The calls whose result is a further part of the same page, which is limited likewise.
const PARTS_OF_A_PAGE = ['mainFrame', 'frames', 'childFrames', 'parentFrame', 'frame', 'locator', 'first', 'last', 'nth', 'filter', 'asElement',
  'context', 'newPage', '$', '$$', 'evaluateHandle', 'frameElement', 'contentFrame', 'ownerFrame', 'elementHandle', 'elementHandles', 'waitForSelector'];

// The calls that wait for a condition of the page (an element that is there, visible, stable or enabled, a load) and end by a
// time-out of their own: one that is still unanswered, or has timed out, says nothing about the page. Every call of LIMITED_CALLS
// made on a locator waits for its element too, its `evaluate` included. The keyboard and the mouse wait for nothing.
const CONDITION_CALLS = ['screenshot', 'setContent', 'addScriptTag', 'hover', 'focus', 'blur', 'press', 'type', 'check', 'uncheck', 'selectOption',
  'dispatchEvent', 'getAttribute', 'textContent', 'innerText', 'innerHTML', 'inputValue', 'isChecked', 'isEnabled', 'isDisabled', 'isEditable',
  'boundingBox', 'scrollIntoViewIfNeeded', 'elementHandle'];
const LOCATOR_EVALUATIONS = ['evaluate', 'evaluateHandle'];
// How long the page has to answer the short call that tells a page that froze from a condition it does not meet.
const PROBE_MS = 5000;

const latches = new WeakMap();
const ownLimit = new AsyncLocalStorage();

// The calls that `fn` makes are not limited here: the caller bounds them and has an outcome of its own for one that is not answered.
// A call it gives up is therefore never held against the page.
const underOwnLimit = (fn) => ownLimit.run(true, fn);

const frozenError = (ms) => new FrozenError(`a page gave no answer to a call within ${ms / 1000} s`);

// True when the page gives no answer to a short call. A call that fails is an answer.
async function silent(latch) {
  if (latch.ask === undefined) return true;
  return (await raceDeadline(latch.ask().catch(() => {}), Date.now() + Math.min(latch.ms, PROBE_MS))) === EXPIRED;
}

function limitOne(target, latch, input = false) {
  if (Array.isArray(target)) { for (const one of target) limitOne(one, latch); return target; }
  if (target === null || typeof target !== 'object' || latches.has(target)) return target;
  latches.set(target, latch);
  const locator = typeof target.nth === 'function';
  for (const name of new Set([...LIMITED_CALLS, ...PARTS_OF_A_PAGE])) {
    const original = target[name];
    if (typeof original !== 'function') continue;
    const limited = LIMITED_CALLS.includes(name);
    const gives = PARTS_OF_A_PAGE.includes(name) ? (value) => limitOne(value, latch) : (value) => value;
    const waits = !input && (CONDITION_CALLS.includes(name) || (locator && LOCATOR_EVALUATIONS.includes(name)));
    target[name] = function call(...args) {
      // A page that froze gets no other call (UI-LAY-19): a `finally` that restores a viewport ends at once.
      if (limited && latch.frozen) return Promise.reject(frozenError(latch.ms));
      const result = original.apply(this, args);
      if (result === null || typeof result !== 'object' || typeof result.then !== 'function') return gives(result);
      if (!limited || ownLimit.getStore() === true) return result.then(gives);
      return new Promise((resolve, reject) => {
        let ended = false;
        const give = () => {
          latch.frozen = true;
          reject(frozenError(latch.ms));
        };
        // Not holding the process alive by itself: the connection to the browser does. A call that waits for a condition and runs
        // into the limit on a page that answers is left to end by its own time-out.
        const timer = setTimeout(async () => {
          if (!waits || (await silent(latch) && !ended)) give();
        }, latch.ms);
        timer.unref();
        // Both outcomes are read here, so one that comes after the limit is never an unhandled rejection.
        result.then((value) => { ended = true; clearTimeout(timer); resolve(gives(value)); }, async (e) => {
          ended = true;
          clearTimeout(timer);
          // Playwright's own time-out of a call is the silence of the page only when the page is silent to another call too.
          if (e && e.name === 'TimeoutError' && waits && await silent(latch)) give(); else reject(e);
        });
      });
    };
  }
  for (const name of ['keyboard', 'mouse']) limitOne(target[name] === undefined ? null : target[name], latch, true);
  return target;
}

// UI-LAY-18: the page, with a limit of `ms` for each call to it. Returns the same object.
const limitPage = (page, ms) => {
  // The call that asks whether the page answers, taken before it is wrapped.
  const { evaluate } = page;
  return limitOne(page, { ms, frozen: false, ask: typeof evaluate === 'function' ? () => evaluate.call(page, () => 1) : undefined });
};

const hasFrozen = (page) => latches.has(page) && latches.get(page).frozen;

// Marks the page frozen, for a silence that is not one of the calls above (the load of a sample), and returns the error of it.
function freeze(page) {
  const latch = latches.get(page);
  latch.frozen = true;
  return frozenError(latch.ms);
}

// Runs `fn`, which works on `page`: when the page froze meanwhile it ends in a FrozenError that says `what` froze, whatever `fn`
// made of the error of the call, so no `catch` on the way turns a frozen page into another outcome.
async function answered(page, what, fn) {
  const froze = () => new FrozenError(`${what} froze: a page gave no answer to a call within ${latches.get(page).ms / 1000} s`);
  let result;
  try {
    result = await fn();
  } catch (e) {
    throw hasFrozen(page) ? froze() : e;
  }
  if (hasFrozen(page)) throw froze();
  return result;
}

// Fonts and images are loaded, and the determinism CSS is in place, before anything is measured.
// The pseudo-locale toggle (UI-PSL-3) is a fixed-position button in a corner of the viewport; in a comparison
// image it would land on different pixels of a sample and of a story, so `compare` hides it (UI-WEB-28). The
// Designer's own render keeps it. The element carries data-pseudo-skip, the attribute of ui-pseudo-locale.js.
const HIDE_TOGGLE_CSS = '[data-pseudo-skip]{display:none!important}';

// options.hideToggle: hide the pseudo-locale toggle (the screenshot comparison does). True when the page holds an image that a settle of
// this document gave up on, so what is read from the page now may not be what a later run reads.
async function settle(page, options) {
  const hide = options && options.hideToggle ? HIDE_TOGGLE_CSS : '';
  await page.addStyleTag({ content: DETERMINISM_CSS + hide });
  return page.evaluate(async (ceilingMs) => {
    await document.fonts.ready;
    // UI-WEB-578: what a settle of this document gave up on (an <img> with the request it had then, the url of a stylesheet image) is
    // not waited for again: a capture settles again when the window grows, and a screen after each step.
    if (window.__uiImagesGivenUp === undefined) Object.defineProperty(window, '__uiImagesGivenUp', { value: new Map() });
    const givenUp = window.__uiImagesGivenUp;
    const request = (img) => [img.currentSrc, img.getAttribute('src'), img.getAttribute('srcset')].join(' ');
    // What has not answered yet: the element or the url, with what to remember of it if the bound runs out.
    const unanswered = new Map();
    const answer = (image, key, remember) => new Promise((resolve) => {
      unanswered.set(key, remember);
      const done = () => { unanswered.delete(key); resolve(); };
      image.addEventListener('load', done);
      image.addEventListener('error', done);
    });
    const images = Array.from(document.images).filter((img) => !img.complete && !(givenUp.has(img) && givenUp.get(img) === request(img)));
    // A lazy image far from the window is not asked for before somebody scrolls to it, so it would never answer: it is made eager,
    // which starts its load at once wherever it is, with no scroll (HTML, lazy loading attributes), also under display:none. The
    // attribute goes back as the page had it once the wait is over, which unloads nothing.
    const lazy = images.filter((img) => img.loading === 'lazy').map((img) => ({ img, was: img.getAttribute('loading') }));
    for (const { img } of lazy) img.setAttribute('loading', 'eager');
    const elements = images.map((img) => answer(img, img, () => request(img)));
    // Images a stylesheet draws: the computed mask-image, -webkit-mask-image and background-image of every rendered element and of its
    // ::before and ::after, every url() of a list. An element that is not rendered (display none, itself or in an ancestor) and a
    // pseudo-element without a box (display none, content none/normal) paint nothing and are skipped. Out of scope: the string form
    // of image-set() (no url()) and elements inside shadow roots (querySelectorAll does not pierce them, as for document.images).
    // Mask images are fetched in CORS mode, so the probe asks the same way (crossOrigin) to land on the entry the page paints
    // from, not on a second no-cors one; a failed load resolves like a failed <img> and a data: URL needs no wait.
    const URL_RE = /url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)'"\s]*))\s*\)/g;
    const collect = (pending, style, cors) => {
      for (const prop of cors ? ['mask-image', '-webkit-mask-image'] : ['background-image']) {
        const value = style.getPropertyValue(prop);
        if (!value || value === 'none') continue;
        for (const m of value.matchAll(URL_RE)) {
          const url = (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]).replace(/\\(.)/g, '$1');
          if (url === '' || url.startsWith('data:') || url.startsWith('#')) continue;
          pending.set(`${cors ? 'cors' : 'plain'} ${url}`, { url, cors });
        }
      }
    };
    const probes = new Map();
    // Asks for every image the stylesheets draw now that has not been asked for yet.
    const probeStylesheets = () => {
      const pending = new Map();
      // Not rendered = computed display:none on the element or an ancestor. Never judged by the box (checkVisibility(),
      // getClientRects()): display:contents has no box of its own yet its ::before/::after and descendants are painted.
      const hiddenCache = new Map();
      const hidden = (el) => {
        if (el === null) return false;
        if (!hiddenCache.has(el)) hiddenCache.set(el, getComputedStyle(el).display === 'none' || hidden(el.parentElement));
        return hiddenCache.get(el);
      };
      for (const el of Array.from(document.querySelectorAll('*'))) {
        if (hidden(el)) continue;
        for (const pseudo of [null, '::before', '::after']) {
          const style = getComputedStyle(el, pseudo);
          if (style.display === 'none') continue;
          if (pseudo !== null && (style.content === 'none' || style.content === 'normal')) continue;
          collect(pending, style, true);
          collect(pending, style, false);
        }
      }
      for (const [key, { url, cors }] of pending) {
        if (probes.has(key) || givenUp.has(key)) continue;
        const probe = new Image();
        if (cors) probe.crossOrigin = 'anonymous';
        probes.set(key, answer(probe, key, () => true));
        probe.src = url;
      }
    };
    const everything = async () => {
      // Asked for beside the <img> elements, so that one of those that never answers does not keep these from being asked for;
      // and once more after them, for what a loaded image has changed.
      if (elements.length > 0) probeStylesheets();
      await Promise.all(elements);
      probeStylesheets();
      await Promise.all(probes.values());
    };
    // A response that never ends must not hang the capture: the wait is raced against the ceiling.
    let timer = null;
    await Promise.race([everything(), new Promise((resolve) => { timer = setTimeout(resolve, ceilingMs); })]);
    clearTimeout(timer);
    for (const [key, remember] of unanswered) givenUp.set(key, remember());
    for (const { img, was } of lazy) img.setAttribute('loading', was);
    // One frame so the loaded images are painted before the capture.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return givenUp.size > 0;
  }, IMAGE_WAIT_MS);
}

// The first element in document order whose `attribute` value is <id> or <id>@<version>, or null. The
// attribute is the web layer's data-ds (UI-MCK-5, the default) or the data-testid that react-native-web
// writes for a testID (UI-RN-19).
async function findRoot(page, id, attribute) {
  const handle = await page.evaluateHandle(({ wanted, attr }) => {
    const all = Array.from(document.querySelectorAll(`[${attr}]`));
    return all.find((el) => {
      const value = el.getAttribute(attr).trim();
      return value === wanted || value.startsWith(`${wanted}@`);
    }) || null;
  }, { wanted: id, attr: attribute || 'data-ds' });
  return handle.asElement();
}

// UI-WEB-65: the longest a story is given, after Storybook marks it shown, for its root element to appear. A fixed bound, shared
// by the screenshot renderer and the accessibility gate: no variable and no config key. The class marks the START of the mount;
// the framework bootstraps the component later.
const ROOT_WAIT_MS = 10000;
const ROOT_POLL_MS = 100;

// findRoot, repeated until the root appears or ROOT_WAIT_MS has passed: the root element, or null (NO-ROOT) only after that
// wait. A root that appeared late starts its fonts and images only now, after the settle of the page that ran before it, so the
// page is settled again (UI-WEB-28); `options` are those of settle, plus `rootWaitMs`: the wait this call may take instead of ROOT_WAIT_MS,
// for a caller that has already spent part of the shared bound (UI-WEB-302). Also a root found at the first look is settled: it may have
// appeared while that earlier settle was running, after it had listed the images to wait for, so only a settle that starts after
// the root is there is sure to wait for the root's images (a slow machine moves the root into that window, never out of it).
// `options.onLapse` is called when that settle gave up on an image.
async function waitForRoot(page, id, attribute, options) {
  let root = await findRoot(page, id, attribute);
  const waitMs = options && options.rootWaitMs !== undefined ? options.rootWaitMs : ROOT_WAIT_MS;
  for (const deadline = Date.now() + waitMs; root === null && Date.now() < deadline;) {
    await new Promise((resolve) => setTimeout(resolve, ROOT_POLL_MS));
    root = await findRoot(page, id, attribute);
  }
  if (root !== null && await settle(page, options) && options && options.onLapse) options.onLapse();
  return root;
}

// UI-WEB-302: the DOM of a story counts as quiet after this long with no mutation (the figure of UI-WA-47).
const QUIET_DOM_MS = 300;
const PHASE_POLL_MS = 50;
// UI-WA-88: a page that could not go on has not gone quiet, and the page itself says when that was: its record of long tasks
// (PerformanceObserver, `longtask`, its child frames included). A task of LONG_TASK_MS or more since the last look starts the count again, as a
// mutation does. How late a look is sent or answered says nothing: a loaded machine is late with a quiet page just as with a busy one, and a
// look sent late can land at the end of a long task and be answered at once. A machine that stands still with no task running leaves no such
// record; so each look adds the time since the one before it for at most QUIET_STEP_CAP_MS. The count is kept here and the page runs no timer
// for it: a page that replaced its timers or its clock is waited for, and bounded, like any other. A page that replaced PerformanceObserver, or
// has none, is judged without the record, by its mutations, its requests and the cap.
const QUIET_STEP_MS = 50;
const QUIET_STEP_CAP_MS = 100;
const LONG_TASK_MS = 100;

// The in-page calls of a page are answered only when its main thread is free: a page that is busy for good never answers
// one. The promise is raced against the deadline (a time in ms); EXPIRED on expiry, else its value, or its rejection. On
// expiry the call stays pending in the page (the context is closed by the caller) and its late rejection is read by the
// race, never left unhandled. The timer is always cleared.
const EXPIRED = Symbol('settle wait expired');
async function raceDeadline(promise, deadline) {
  let timer;
  const expiry = new Promise((resolve) => { timer = setTimeout(() => resolve(EXPIRED), Math.max(deadline - Date.now(), 0)); });
  try {
    return await Promise.race([promise, expiry]);
  } finally {
    clearTimeout(timer);
  }
}

// True when the DOM of the page has had no mutation and the page no long task, and `requests` (optional: `{ inFlight(), changes() }`) none in flight and none started
// or ended, for `quietMs` of the time the page ran (UI-WA-88); false when that does not happen before `deadline` (a time in ms, wall time).
// The page keeps only counts of its mutations and long tasks, in a property that is not enumerable. A navigation discards it: it is installed
// again and the count of quiet starts again. A look that fails throws the error of the browser; with `retryErrors` (the wait of a screen,
// whose page may be navigating, so that the look finds no context) the count starts again and the wait goes on to its deadline.
// Bounded by its own deadline, so its looks are under no limit of a call (UI-LAY-18).
function waitQuiet(page, quietMs, deadline, options) {
  return underOwnLimit(() => quietWithin(page, quietMs, deadline, options));
}

async function quietWithin(page, quietMs, deadline, { requests, retryErrors = false } = {}) {
  let quiet = 0;
  let previous = null;
  let seen;
  while (Date.now() < deadline) {
    try {
      const answer = await raceDeadline(page.evaluate((longTaskMs) => {
        let state = window.__uiQuiet;
        const fresh = state === undefined;
        if (fresh) {
          state = { mutations: 0, longTasks: 0, take: null };
          new MutationObserver(() => { state.mutations += 1; }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
          try {
            const count = (entries) => { for (const entry of entries) if (entry.duration >= longTaskMs) state.longTasks += 1; };
            const tasks = new PerformanceObserver((list) => count(list.getEntries()));
            tasks.observe({ type: 'longtask' });
            // What the observer has not yet been handed, a task that has just ended included.
            state.take = () => count(tasks.takeRecords());
          } catch (_) { /* no record of long tasks in this page */ }
          Object.defineProperty(window, '__uiQuiet', { value: state });
        }
        try { if (state.take !== null) state.take(); } catch (_) { /* a replaced PerformanceObserver */ }
        return { fresh, mutations: state.mutations, longTasks: state.longTasks };
      }, LONG_TASK_MS), deadline);
      if (answer === EXPIRED) return false;
      const now = performance.now();
      const look = `${answer.mutations} ${answer.longTasks} ${requests ? requests.changes() : 0}`;
      const changed = previous === null || answer.fresh || look !== seen || (requests !== undefined && requests.inFlight() > 0);
      quiet = changed ? 0 : quiet + Math.min(now - previous, QUIET_STEP_CAP_MS);
      previous = now;
      seen = look;
      if (quiet >= quietMs) return true;
    } catch (e) {
      if (!retryErrors) throw e;
      previous = null;
    }
    await new Promise((resolve) => setTimeout(resolve, QUIET_STEP_MS));
  }
  return false;
}
// How long the event of a failed play function is waited for when the poll sees 'errored' first (well under a second).
const ERRORED_GRACE_MS = 400;

// The wait of a story that is captured or scanned, after Storybook marked it shown (`sb-show-main`, which only says the mount STARTED),
// shared by the screenshot renderers and the accessibility story scan (UI-WEB-302, UI-RN-74, UI-WA-55), in this order: content in the
// story container, sharing the ROOT_WAIT_MS of UI-WEB-65 with the later wait for the root; Storybook's completed render with its `play`;
// a DOM with no mutation for QUIET_DOM_MS (waitQuiet, UI-WA-88). The last two are bound by `storyTimeoutMs` together. Not a settle: the caller settles
// (UI-WEB-28) after. Returns `{ rootWaitMs, lapsed }`: what is left of the shared bound, for the caller's waitForRoot, and whether no content
// came within that bound. A story that fails or does not
// get there in time is a BrowserError naming it (UI-WEB-303).
async function waitForStoryRendered(page, storyId, { storyTimeoutMs = STORY_TIMEOUT_MS } = {}) {
  const contentStart = Date.now();
  const hasContainer = await page.evaluate(() => document.getElementById('storybook-root') !== null || document.getElementById('root') !== null);
  // No container at all is a page that is no Storybook: there is nothing to wait for. An empty one is not an error either: the
  // capture goes on after the bound and the story is judged as before (an element story with no root is NO-ROOT).
  // #storybook-root is the container of Storybook 7+, #root the older one.
  let lapsed = false;
  if (hasContainer) {
    try {
      await page.waitForFunction(() => [document.getElementById('storybook-root'), document.getElementById('root')]
        .some((el) => el !== null && (el.childElementCount > 0 || el.textContent.trim() !== '')), undefined, { timeout: ROOT_WAIT_MS });
    } catch (e) {
      if (e.name !== 'TimeoutError') throw e;
      lapsed = true;
    }
  }
  const rootWaitMs = Math.max(0, ROOT_WAIT_MS - (Date.now() - contentStart));
  const deadline = Date.now() + storyTimeoutMs;
  const remaining = () => Math.max(1, deadline - Date.now());
  // The render phase of the preview (Storybook 7+: currentRender.phase). The render and the play function are over in 'completed',
  // 'afterEach' and 'finished': 'completed' is transient in Storybook 10, which goes on to 'afterEach' and 'finished' within a few ms, so a
  // poll that starts late never sees it. Any other phase (playing, aborted, unknown ones) keeps waiting. A preview with no such phase
  // (older, custom, or no Storybook) skips this wait only. 'errored' (or the error display) is a render that failed, but NOT where a failed
  // play function ends: Storybook 10 passes through 'errored' for a moment, emits `playFunctionThrewException` (or
  // `unhandledErrorsWhilePlaying`, an array of errors) on the preview channel and goes on to 'finished' with no error display. The channel
  // keeps the arguments of the last event of each type (`last`) and both events precede 'completing', so the same evaluation that sees the
  // render over reads them: no listener to install before the story, no second race with the next phase. A payload is a serialized error
  // (`name`, `message`, `stack`); one with no message is still a failure and is named by its name. A story the poll has seen in 'errored'
  // is never accepted, whatever phase it ends in: it is refused with the error line when the event is readable (also after the phase moved
  // on) and with the generic message when it is not (no channel, no `last`, a `last` that throws, no event within the grace).
  let phase;
  try {
    phase = await page.waitForFunction((graceMs) => {
      const preview = window.__STORYBOOK_PREVIEW__;
      const render = preview && typeof preview === 'object' ? preview.currentRender : null;
      // A page this poll has seen in 'errored' stays failed: the marker is set at the first look and nothing below clears it.
      const wasErrored = window.__uiWebErroredSince !== undefined;
      if (!render || typeof render.phase !== 'string') return wasErrored ? { state: 'errored', playError: null } : { state: 'none' };
      const errored = render.phase === 'errored' || document.body.classList.contains('sb-show-errordisplay');
      if (errored && !wasErrored) window.__uiWebErroredSince = performance.now();
      if (!errored && !['completed', 'afterEach', 'finished'].includes(render.phase)) return false;
      let playError = null;
      const line = (err) => {
        const text = err && typeof err === 'object' ? (typeof err.message === 'string' ? err.message : '') : (typeof err === 'string' ? err : '');
        const first = text.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/).find((l) => l.trim() !== '');
        if (first !== undefined) return first.trim();
        return err && typeof err === 'object' && typeof err.name === 'string' && err.name !== '' ? err.name : 'an error with no message';
      };
      // No guard on the channel or on `last`: a page with no channel, a channel with no `last` and a `last` that throws all end in the catch,
      // which keeps the story as it was judged before (it is no failure of the story).
      try {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const threw = channel.last('playFunctionThrewException');
        const unhandled = channel.last('unhandledErrorsWhilePlaying');
        if (Array.isArray(threw)) playError = line(threw[0]);
        else if (Array.isArray(unhandled)) playError = line(Array.isArray(unhandled[0]) ? unhandled[0][0] : unhandled[0]);
      } catch (_) { /* a channel that cannot answer is no failure of the story */ }
      // 'errored' with no error display and no event yet: the event may be emitted a moment after the phase is set, so it gets a short grace
      // from the first look at that phase; a preview that stays in 'errored' with no event is refused when the grace is over. A render that
      // went on from 'errored' to the end has no more time to give: the event is read now, and with none the story is refused all the same.
      if (errored && playError === null && !document.body.classList.contains('sb-show-errordisplay')
        && performance.now() - window.__uiWebErroredSince < graceMs) return false;
      return { state: errored || window.__uiWebErroredSince !== undefined ? 'errored' : 'completed', playError };
    }, ERRORED_GRACE_MS, { timeout: remaining(), polling: PHASE_POLL_MS });
  } catch (e) {
    if (e.name === 'TimeoutError') throw new BrowserError(`the story ${storyId} does not reach the completed render (its play function included) within ${storyTimeoutMs} ms`);
    throw e;
  }
  const outcome = await phase.jsonValue();
  if (outcome.playError !== undefined && outcome.playError !== null) throw new BrowserError(`the story ${storyId} failed to render or its play function threw: ${outcome.playError}`);
  if (outcome.state === 'errored') throw new BrowserError(`the story ${storyId} failed to render or its play function threw`);
  if (!(await waitQuiet(page, QUIET_DOM_MS, deadline))) throw new BrowserError(`the story ${storyId} does not reach a DOM quiet for ${QUIET_DOM_MS} ms within ${storyTimeoutMs} ms`);
  return { rootWaitMs, lapsed };
}

// UI-WEB-28: a shot that never passes through a 1x1 window. Playwright's `fullPage` capture shrinks the window and restores it, and a
// CSS anchor-positioned element keeps the position-try fallback it chose at that size; which frame lands in the PNG is a race, so one
// source gave different images. Instead the window is grown to what the shot needs, the page is settled again for the new layout
// (`settleOptions` are those of settle), an ordinary capture of the window follows, and the window is put back, because a pool hands
// the page to the next call. What the shot needs: with a `clip` (page coordinates), the window up to the clip's right and bottom edge and
// no further, so a clip inside the window changes nothing (no resize, no new measure: the clip was computed in the window it is captured
// in); without one, the whole document, max(window, scroll size) in both directions, the extent `fullPage` covered, horizontal overflow
// included. The window never gets smaller than it is. The page is scrolled to its origin first, so page and window coordinates are the same.
// A window that grows relays the page out (a `min-width` media rule, `vh` sizes), so the clip given may be stale: `measure` (optional,
// returns the clip) is called again after the settle in the grown window and its clip is the one shot. If that clip still reaches past the
// grown window, the window grows once more to it, is settled and measured again; there it stops (bounded), and the latest clip is shot.
async function shootPage(page, { clip, measure, settleOptions } = {}) {
  const size = page.viewportSize();
  if (size === null || size === undefined) throw new BrowserError('the page has no viewport size: a capture without fullPage sizes the window to what it shoots');
  const need = clip !== undefined
    ? { width: Math.ceil(clip.x + clip.width), height: Math.ceil(clip.y + clip.height) }
    : await page.evaluate(() => ({ width: Math.ceil(document.documentElement.scrollWidth), height: Math.ceil(document.documentElement.scrollHeight) }));
  const options = { animations: 'disabled', caret: 'hide', type: 'png' };
  if (clip !== undefined) options.clip = clip;
  await page.evaluate(() => window.scrollTo(0, 0));
  let width = Math.max(size.width, need.width);
  let height = Math.max(size.height, need.height);
  if (height === size.height && width === size.width) return page.screenshot(options);
  await page.setViewportSize({ width, height });
  try {
    await settle(page, settleOptions);
    if (clip !== undefined && measure !== undefined) {
      options.clip = await measure();
      const wider = Math.max(width, Math.ceil(options.clip.x + options.clip.width));
      const higher = Math.max(height, Math.ceil(options.clip.y + options.clip.height));
      if (wider !== width || higher !== height) {
        width = wider;
        height = higher;
        await page.setViewportSize({ width, height });
        await settle(page, settleOptions);
        options.clip = await measure();
      }
    }
    return await page.screenshot(options);
  } finally {
    await page.setViewportSize(size);
  }
}

// UI-WEB-570: what shootRoot returns for a root of zero size that cannot be captured.
const ZERO_SIZE_ROOT = 'zero-size-root';

// The PNG of the root's bounding box, null when there is no root, or ZERO_SIZE_ROOT. `outset` (CSS px, default 0: the box itself) grows the region on
// every side, clamped to the page, so what a box paints outside itself (a focus ring) is in the shot. The default stays 0 because the
// shared driver also serves a layer whose captured region is the box alone (UI-RN-19); the web renderer passes its own outset (UI-WEB-27).
// `region` (optional, the web layer only) widens the region before the outset: `extent: true` takes the union of the root's border box and
// the border boxes of its counted descendants (UI-WEB-295), and `extra` ({top, right, bottom, left} in CSS px) is added to the outset
// side by side (UI-WEB-296).
async function shootRoot(page, id, attribute, outset = 0, region = {}) {
  const root = await findRoot(page, id, attribute);
  if (root === null) return null;
  // UI-WEB-570, UI-WEB-571: zero size alone is no finding. The capture is tried as before, and only a failed one of a root whose box has no
  // width or no height is named; every other failure stays the error of the browser library.
  const orZeroSize = async (capture) => {
    try {
      return await capture();
    } catch (e) {
      let zero = false;
      try {
        zero = await root.evaluate((el) => { const b = el.getBoundingClientRect(); return el.isConnected && (b.width === 0 || b.height === 0); });
      } catch (_) { /* the page cannot answer: the capture error stands */ }
      if (zero) return ZERO_SIZE_ROOT;
      throw e;
    }
  };
  const options = { animations: 'disabled', caret: 'hide', type: 'png' };
  if (!(outset > 0)) return orZeroSize(() => root.screenshot(options));
  const extra = { top: 0, right: 0, bottom: 0, left: 0, ...(region.extra || {}) };
  // Page coordinates, whole pixels, rounded outwards so the box is never cut by a fraction; the page is as large as its scrollable
  // content (never smaller than the viewport), which is where the region stops at an edge.
  // A function, not a value: a window that has to grow relays the page out, so the region is measured again in the grown window (shootPage).
  // The window UI-WEB-295 clamps to is the one the page was shown in, not the grown one: a child that reaches past it stays clipped to it.
  const shown = page.viewportSize();
  const measure = () => root.evaluate((el, { grow, wantExtent, more, view }) => {
    const scrollX = window.scrollX || 0;
    const scrollY = window.scrollY || 0;
    const box = el.getBoundingClientRect();
    let { left, top, right, bottom } = box;
    if (wantExtent) {
      // UI-WEB-295: a descendant counts when its box has an area, it is rendered visible and its box meets the viewport; its box is
      // clipped by its overflow-clipping ancestors and then to the viewport before the union, so a helper parked off-screen never widens the region. Not visible is: its own
      // `visibility: hidden`, or `display: none` or `opacity: 0` on itself or on an ancestor inside the root (a visible child of an
      // invisible parent is invisible, too).
      // The containing block of an element (UI-WEB-300), as the nearest ancestor element that is it, or null when it is the viewport. One list of
      // triggers (UI-WEB-301) serves absolute and fixed alike: transform, perspective, filter or backdrop-filter not none; contain with layout,
      // paint, strict or content (size, inline-size and style alone do not); will-change naming one of those four properties. An absolute
      // element additionally takes its nearest positioned ancestor; a fixed one otherwise has the viewport; any other one has its nearest
      // block ancestor (not inline, not display: contents).
      const establishes = (s) => {
        if (['transform', 'perspective', 'filter', 'backdrop-filter'].some((p) => (s.getPropertyValue(p) || 'none') !== 'none')) return true;
        if (s.contain.split(/\s+/).some((v) => ['layout', 'paint', 'strict', 'content'].includes(v))) return true;
        return s.willChange.split(',').some((v) => ['transform', 'perspective', 'filter', 'backdrop-filter'].includes(v.trim()));
      };
      const containingBlock = (node) => {
        const position = getComputedStyle(node).position;
        for (let a = node.parentElement; a !== null; a = a.parentElement) {
          const s = getComputedStyle(a);
          if (position === 'fixed') {
            if (establishes(s)) return a;
          } else if (position === 'absolute') {
            if (establishes(s) || s.position !== 'static') return a;
          } else if (s.display !== 'inline' && s.display !== 'contents') {
            return a;
          }
        }
        return null;
      };
      const invisible = (node) => {
        for (let n = node; n !== null && n !== el; n = n.parentElement) {
          const s = getComputedStyle(n);
          if (s.display === 'none' || Number(s.opacity) === 0) return true;
        }
        return false;
      };
      for (const child of el.querySelectorAll('*')) {
        const b = child.getBoundingClientRect();
        if (!(b.width > 0 && b.height > 0) || getComputedStyle(child).visibility === 'hidden' || invisible(child)) continue;
        let l = b.left;
        let t = b.top;
        let r = b.right;
        let bt = b.bottom;
        // UI-WEB-299, UI-WEB-300: clipped by the padding box of the ancestors on its containing-block chain, up to and including the root,
        // whose overflow is not visible on either axis; an ancestor that the chain jumps over does not clip.
        for (let a = containingBlock(child); a !== null && el.contains(a); a = containingBlock(a)) {
          const s = getComputedStyle(a);
          if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
          const ab = a.getBoundingClientRect();
          l = Math.max(l, ab.left + a.clientLeft);
          t = Math.max(t, ab.top + a.clientTop);
          r = Math.min(r, ab.left + a.clientLeft + a.clientWidth);
          bt = Math.min(bt, ab.top + a.clientTop + a.clientHeight);
        }
        l = Math.max(l, 0);
        t = Math.max(t, 0);
        r = Math.min(r, view === null ? window.innerWidth : view.width);
        bt = Math.min(bt, view === null ? window.innerHeight : view.height);
        if (r > l && bt > t) {
          left = Math.min(left, l);
          top = Math.min(top, t);
          right = Math.max(right, r);
          bottom = Math.max(bottom, bt);
        }
      }
    }
    const doc = document.documentElement;
    const x0 = Math.max(0, Math.floor(left + scrollX - grow - more.left));
    const y0 = Math.max(0, Math.floor(top + scrollY - grow - more.top));
    const x1 = Math.min(doc.scrollWidth, Math.ceil(right + scrollX + grow + more.right));
    const y1 = Math.min(doc.scrollHeight, Math.ceil(bottom + scrollY + grow + more.bottom));
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }, { grow: outset, wantExtent: region.extent === true, more: extra, view: shown || null });
  // The clip is in page coordinates and the root need not be inside the window: shootPage grows the window to it.
  const clip = await measure();
  return orZeroSize(() => shootPage(page, { clip, measure, settleOptions: region.settle }));
}

// A static file server on a local port for a built Storybook; a story page cannot load its modules from
// file://. Returns {url, close}.
function serveStatic(dir) {
  const base = path.resolve(dir);
  const server = http.createServer((req, res) => {
    const target = path.join(base, decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname));
    // The request path never leaves the served directory.
    if (target !== base && !target.startsWith(base + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(target, (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({
      url: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((done) => server.close(() => done())),
    }));
  });
}

// UI-LAY-8, UI-LAY-10: the pages of one browser for concurrent calls. `use(fn)` runs `fn(page)` on a page no other call is using, each
// page in a browser context of its own (newContext, `options` as there); at most `size` pages exist, and a call that finds all of
// them busy waits for one. A page serves one call at a time and is reused by the next, as the one page of the serial code was.
// `warm()` makes the first page at once, so a context that cannot be made fails where the serial code failed. The contexts close
// with the browser. `use(fn, retire)`: when `fn` throws, `retire(error, context)` says whether its page is gone (it has then closed
// the context); such a page is never used again, and a later call makes a new one (UI-LAY-15). `callTimeoutMs` (optional) limits each
// call to a page (UI-LAY-18); a page that froze ends the call in a FrozenError.
function pagePool(browser, viewport, size, options, callTimeoutMs) {
  const slots = [];
  const idle = [];
  const waiting = [];
  const make = async () => {
    const slot = {};
    slots.push(slot);
    try {
      // Through the exports, as the renderers call it: a test stand-in for the browser replaces the exported functions.
      slot.context = await module.exports.newContext(browser, viewport, options);
      slot.page = await slot.context.newPage();
      if (callTimeoutMs !== undefined) limitPage(slot.page, callTimeoutMs);
    } catch (e) {
      slots.splice(slots.indexOf(slot), 1);
      // A call may be waiting for the capacity this failed page held: let it try again.
      const w = waiting.shift();
      if (w) w(null);
      throw e;
    }
    return slot;
  };
  const acquire = async () => {
    for (;;) {
      if (idle.length > 0) return idle.pop();
      if (slots.length < size) return make();
      const slot = await new Promise((resolve) => waiting.push(resolve));
      if (slot !== null) return slot;
    }
  };
  const release = (slot) => {
    const w = waiting.shift();
    if (w) w(slot); else idle.push(slot);
  };
  const drop = (slot) => {
    slots.splice(slots.indexOf(slot), 1);
    const w = waiting.shift();
    if (w) w(null);
  };
  const use = async (fn, retire) => {
    const slot = await acquire();
    let gone = false;
    try {
      return await answered(slot.page, 'a page', () => fn(slot.page));
    } catch (e) {
      gone = retire !== undefined && await retire(e, slot.context);
      throw e;
    } finally {
      if (gone) drop(slot); else release(slot);
    }
  };
  return { use, warm: () => use(async () => {}) };
}

// A static server started on first use and shared by concurrent callers: one server, not one per racing call.
function lazyServer(dir) {
  let started = null;
  return {
    get() {
      if (started === null) started = module.exports.serveStatic(dir);
      return started;
    },
    async close() {
      // A server that never started has nothing to close; its error already reached the call that asked for it.
      if (started !== null) await started.then((s) => s.close(), () => {});
    },
  };
}

module.exports = { LostError, unlessLost, abandonedRun, resetLost, browserLost, stopIfLost, NotOpenedError, FrozenError, LIMITED_CALLS, PARTS_OF_A_PAGE, limitPage, silent: (page) => silent(latches.get(page)), underOwnLimit, hasFrozen, freeze, answered, IMAGE_WAIT_MS, STORY_TIMEOUT_MS, ROOT_WAIT_MS, BrowserError, launch, newContext, settle, findRoot, waitForRoot, waitForStoryRendered, EXPIRED, raceDeadline, waitQuiet, shootRoot, shootPage, serveStatic, pagePool, lazyServer, ZERO_SIZE_ROOT };
