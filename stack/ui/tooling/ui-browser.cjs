// ui-browser.cjs — the one place that drives the headless browser, shared by the platform layers that
// screenshot in a browser (stack/ui-web: facts UI-WEB-20, UI-WEB-21, UI-WEB-27, UI-WEB-28, UI-WEB-65; stack/ui-react-native:
// UI-RN-19). Playwright and its Chromium build are a dependency of the layer, installed with the versions of
// the table in its README; this module loads them when a browser is needed and nowhere else, so every other
// script runs on Node core only. Not a command: it is required.

'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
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

// The longest settle() waits for the images a stylesheet draws (mask-image, -webkit-mask-image, background-image). A file served
// by the local server or read from disk loads in well under a second; 5 s leaves room for a slow CI runner and a large icon set
// yet stays far below the per-test timeout, so a url() whose server never answers costs a few seconds, not the run. On expiry
// the wait ends like a failed image: the capture goes ahead without it.
const CSS_IMAGE_WAIT_MS = 5000;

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

async function launch() {
  const playwright = loadPlaywright();
  try {
    return await playwright.chromium.launch({ headless: true, args: DETERMINISM_ARGS });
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

// Fonts and images are loaded, and the determinism CSS is in place, before anything is measured.
// The pseudo-locale toggle (UI-PSL-3) is a fixed-position button in a corner of the viewport; in a comparison
// image it would land on different pixels of a sample and of a story, so `compare` hides it (UI-WEB-28). The
// Designer's own render keeps it. The element carries data-pseudo-skip, the attribute of ui-pseudo-locale.js.
const HIDE_TOGGLE_CSS = '[data-pseudo-skip]{display:none!important}';

// options.hideToggle: hide the pseudo-locale toggle (the screenshot comparison does).
async function settle(page, options) {
  const hide = options && options.hideToggle ? HIDE_TOGGLE_CSS : '';
  await page.addStyleTag({ content: DETERMINISM_CSS + hide });
  await page.evaluate(async (ceilingMs) => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images).map((img) => (img.complete ? null : new Promise((resolve) => {
      img.addEventListener('load', resolve);
      img.addEventListener('error', resolve);
    }))));
    // Images a stylesheet draws: the computed mask-image, -webkit-mask-image and background-image of every rendered element and of its
    // ::before and ::after, every url() of a list. An element that is not rendered (display none, itself or in an ancestor) and a
    // pseudo-element without a box (display none, content none/normal) paint nothing and are skipped. Out of scope: the string form
    // of image-set() (no url()) and elements inside shadow roots (querySelectorAll does not pierce them, as for document.images).
    // Mask images are fetched in CORS mode, so the probe asks the same way (crossOrigin) to land on the entry the page paints
    // from, not on a second no-cors one; a failed load resolves like a failed <img> and a data: URL needs no wait.
    const URL_RE = /url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)'"\s]*))\s*\)/g;
    const pending = new Map();
    const collect = (style, cors) => {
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
        collect(style, true);
        collect(style, false);
      }
    }
    const probes = Array.from(pending.values()).map(({ url, cors }) => new Promise((resolve) => {
      const probe = new Image();
      if (cors) probe.crossOrigin = 'anonymous';
      probe.addEventListener('load', resolve);
      probe.addEventListener('error', resolve);
      probe.src = url;
    }));
    // A response that never ends must not hang the capture: the wait is raced against the ceiling.
    let timer = null;
    await Promise.race([Promise.all(probes), new Promise((resolve) => { timer = setTimeout(resolve, ceilingMs); })]);
    clearTimeout(timer);
    // One frame so the loaded images are painted before the capture.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, CSS_IMAGE_WAIT_MS);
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
async function waitForRoot(page, id, attribute, options) {
  let root = await findRoot(page, id, attribute);
  const waitMs = options && options.rootWaitMs !== undefined ? options.rootWaitMs : ROOT_WAIT_MS;
  for (const deadline = Date.now() + waitMs; root === null && Date.now() < deadline;) {
    await new Promise((resolve) => setTimeout(resolve, ROOT_POLL_MS));
    root = await findRoot(page, id, attribute);
  }
  if (root !== null) await settle(page, options);
  return root;
}

// UI-WEB-302: the DOM of a story counts as quiet after this long with no mutation (the figure of UI-WA-47).
const QUIET_DOM_MS = 300;
const PHASE_POLL_MS = 50;
// How long the event of a failed play function is waited for when the poll sees 'errored' first (well under a second).
const ERRORED_GRACE_MS = 400;

// The wait of a story that is captured or scanned, after Storybook marked it shown (`sb-show-main`, which only says the mount STARTED),
// shared by the screenshot renderers and the accessibility story scan (UI-WEB-302, UI-RN-74, UI-WA-55), in this order: content in the
// story container, sharing the ROOT_WAIT_MS of UI-WEB-65 with the later wait for the root; Storybook's completed render with its `play`;
// a DOM with no mutation for QUIET_DOM_MS. The last two are bound by `storyTimeoutMs` together. Not a settle: the caller settles
// (UI-WEB-28) after. Returns `{ rootWaitMs }`, what is left of the shared bound, for the caller's waitForRoot. A story that fails or does not
// get there in time is a BrowserError naming it (UI-WEB-303).
async function waitForStoryRendered(page, storyId, { storyTimeoutMs = STORY_TIMEOUT_MS } = {}) {
  const contentStart = Date.now();
  const hasContainer = await page.evaluate(() => document.getElementById('storybook-root') !== null || document.getElementById('root') !== null);
  // No container at all is a page that is no Storybook: there is nothing to wait for. An empty one is not an error either: the
  // capture goes on after the bound and the story is judged as before (an element story with no root is NO-ROOT).
  // #storybook-root is the container of Storybook 7+, #root the older one.
  if (hasContainer) {
    try {
      await page.waitForFunction(() => [document.getElementById('storybook-root'), document.getElementById('root')]
        .some((el) => el !== null && (el.childElementCount > 0 || el.textContent.trim() !== '')), undefined, { timeout: ROOT_WAIT_MS });
    } catch (e) {
      if (e.name !== 'TimeoutError') throw e;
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
  // A mutation observer from here on: the DOM is quiet once the last mutation is QUIET_DOM_MS old.
  await page.evaluate(() => {
    const state = { last: performance.now() };
    window.__uiWebQuiet = state;
    new MutationObserver(() => { state.last = performance.now(); })
      .observe(document, { childList: true, attributes: true, characterData: true, subtree: true });
  });
  try {
    await page.waitForFunction((quietMs) => performance.now() - window.__uiWebQuiet.last >= quietMs, QUIET_DOM_MS, { timeout: remaining(), polling: PHASE_POLL_MS });
  } catch (e) {
    if (e.name === 'TimeoutError') throw new BrowserError(`the story ${storyId} does not reach a DOM quiet for ${QUIET_DOM_MS} ms within ${storyTimeoutMs} ms`);
    throw e;
  }
  return { rootWaitMs };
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
// with the browser.
function pagePool(browser, viewport, size, options) {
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
  const use = async (fn) => {
    const slot = await acquire();
    try { return await fn(slot.page); } finally { release(slot); }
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

module.exports = { CSS_IMAGE_WAIT_MS, STORY_TIMEOUT_MS, ROOT_WAIT_MS, BrowserError, launch, newContext, settle, findRoot, waitForRoot, waitForStoryRendered, shootRoot, shootPage, serveStatic, pagePool, lazyServer, ZERO_SIZE_ROOT };
