// ui-a11y-core.cjs — the accessibility gate of the platform layers that render in a browser: axe-core on the states of
// the elements of a run and on the listed screens of the application, and a keyboard walk of each. One implementation for
// stack/ui-web (the UI-WA facts) and stack/ui-react-native (the UI-RNA facts); each layer's `*-a11y.cjs` is a few lines that
// pass its profile to `bind`. Not a command: it is required. The specification of record is those fact sets; where
// this file and that contract differ, the contract wins.
//
//   <script> scan --elements <file> --out <dir> [--storybook <dir>] [--routes <file>] [--release] [--root <dir>]
//   <script> check-routes --routes <file>
//   <script> self-test
//
// scan       <file> is the output of the layer's screenshot `select`. Each element of it is checked in the story of each
//            state, then every screen of `screens` in the layer's config at the base URL the profile reads. Prints one
//            finding per line, sorted in byte order, and exits 1; with none it prints `<name>: OK (<N> states)`. --out
//            receives the raw axe result of every state. --routes <file> turns route coverage on (UI-WA-39..41): the
//            file holds the output of the consumer's routes command, and the findings ROUTE-NOT-COVERED and
//            SCREEN-NO-ROUTE join the others. A run with no element and no screen opens no browser. Without --release a
//            MISSING-STORY of a component that declares the element at a plain-integer version below the current one is the
//            non-failing `DEBT-MISSING-STORY <component> <ID>@<declared> <state>, current version is <current>` (UI-WA-46,
//            UI-WEB-61); only the release jobs pass --release, which keeps it a failing MISSING-STORY (UI-WEB-34). NO-ROOT and
//            the MISSING-STORY of a component at the current version stay failing (UI-WEB-63).
//            The stories and the screen states of a scan run with up to `UI_RENDER_WORKERS` pages of the one browser (default 4, 1 =
//            serial; UI-WA-53, UI-LAY-8): a story on the page of one worker, a screen state in a fresh context of its own (UI-WA-27).
//            The findings, the files and the exit code are those of the serial run (UI-WA-54, UI-LAY-9); a bad value is exit 2
//            naming the variable, before a browser starts (UI-LAY-11). `self-test` is serial and never reads it.
// check-routes  reads the routes file and exits 1 with one message when it holds no route or a malformed line
//            (UI-WA-42); the job runs it before it starts the application.
// self-test  runs the same checks on a broken and a clean fixture and on sixteen screens and fails unless the findings are
//            exactly the expected ones.
// Exit: 0 clean; 1 findings or a failed run (the browser cannot start, a story fails to render, no readable
// index.json); 2 usage error or bad config. No option and no variable skips a check or substitutes a browser:
// `runScan` takes its browser driver as a parameter for the tests of the layer, and the command line never
// passes one.
//
// The profile of a layer: { name, screenshotsName, ConfigError, loadConfig(root) -> {viewport, screens},
// rootAttr, storyAttrs: {ds, state}, appUrlVar, appUrl() } — `name` is the script's name (the prefix of every line it
// prints), `screenshotsName` the name of the layer's screenshot script (whose `skipped` line an empty run starts with),
// `rootAttr` the attribute that tags the root element of a story (`data-ds` for the web, `data-testid` for React
// Native), `storyAttrs` the two attributes of <body> that carry a story's `ds` and `state`, the optional `combinations: true` (the web
// layer: a `state` that holds several names is a combination story, UI-WA-2), `appUrlVar` the name of the
// variable that holds the base URL of the application and `appUrl()` its value.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const core = require('./ui-screenshots-core.cjs');
const { statesOf, parseRoutes, routeFindings, RoutesError } = require('./ui-screens.cjs');
const { UsageError, cmp } = require('./ui-linkage.cjs');
const { readWorkerCount, runPool } = require('./ui-workers.cjs');
const png = require('./ui-png.cjs');
const uiRoot = require('./ui-root.cjs');
const browserLib = require('./ui-browser.cjs');
const fixtures = require('./ui-a11y-fixtures.cjs');

// UI-WA-6: exactly these rule tags; best-practice and experimental rules are not run.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MAX_TABS = 200;
const FOCUS_MARGIN = 8;
const STEP_TIMEOUT_MS = 10000;
const { STORY_TIMEOUT_MS } = browserLib;
// UI-WA-28: the longest a `setup` script may take to settle.
const SETUP_TIMEOUT_MS = 30000;
// UI-WA-19: a state with no `setup` is scanned once the network is idle and the DOM has had no mutation for SETTLE_QUIET_MS, the
// whole wait bounded by SETTLE_TIMEOUT_MS. Fixed constants: no environment variable, no config key.
const SETTLE_QUIET_MS = 300;
const SETTLE_TIMEOUT_MS = 10000;
const BLOCKED_FILE = 'blocked-requests.txt';
const CUT_OFF_FILE = 'walk-cut-off.txt';
const SELF_TEST_VIEWPORT = { width: 1280, height: 800 };

class AxeError extends browserLib.BrowserError {}

// ---------------------------------------------------------------------------
// In-page agent (UI-WA-9..11). Runs in the browser: it must stay self-contained (Playwright sends its source).
// ---------------------------------------------------------------------------

// dialog: the root is a dialog element of a screen (UI-WA-35), so a target is written from the body (UI-WA-20) and the focus
// outside the root is described, not only noticed.
function installAgent({ mark, temp, dialog }) {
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
  // UI-WA-60: the modal of a story in dialog mode and the judged area; both stay null in every other walk.
  let modal = null;
  let area = null;
  // The temporary element of reset() is not counted, so it never shifts a path.
  const stepOf = (el) => {
    if (el === document.body) return 'body';
    const tag = el.localName;
    if (el.id) return `${tag}#${el.id}`;
    const siblings = Array.from(el.parentNode.children).filter((c) => !c.hasAttribute(temp));
    return `${tag}:nth-child(${siblings.indexOf(el) + 1})`;
  };
  const targetOf = (el, root = dialog ? document.body : rootEl()) => {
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
  const stops = () => {
    const root = rootEl();
    const all = Array.from(root.querySelectorAll(SELECTOR));
    if (root !== document.body && root.matches(SELECTOR)) all.unshift(root);
    return all.filter(interactiveNow);
  };
  window.__uiA11y = {
    // UI-WA-60: the nearest visible aria-modal element that is the element root or wraps it, else the first visible one inside
    // it. role="dialog" alone is not looked at. True when the story is walked in dialog mode.
    modalStory() {
      const root = rootEl();
      const isModal = (el) => el.getAttribute('aria-modal') === 'true' && rendered(el);
      for (let n = root; n !== null && modal === null; n = n.parentElement) if (isModal(n)) { modal = n; area = root; }
      if (modal === null) {
        modal = Array.from(root.querySelectorAll('[aria-modal="true"]')).find(isModal) || null;
        area = modal;
      }
      return modal !== null;
    },
    // UI-WA-64: the elements of the element root that may be focus guards.
    rootStops() { return stops().filter((el) => el.getAttribute('tabindex') === '0').map(idOf); },
    // UI-WA-64: the ids that pass focus on: given focus, another element holds it one animation frame later. An element that
    // never got the focus (focus() does nothing behind a native modal dialog) passed nothing on. Nothing is blurred first: a
    // page may take back focus that is lost to nothing, and would move it off an element that keeps it. Focus is put back afterwards, so the Escape and Tab that may follow start where the walk stood.
    async guards(ids) {
      const before = document.activeElement;
      const found = [];
      for (const id of ids) {
        const el = known[id];
        // The event also fires when a guard passes focus on synchronously, inside focus().
        let got = false;
        const onFocus = () => { got = true; };
        el.addEventListener('focus', onFocus);
        el.focus({ preventScroll: true });
        await new Promise((resolve) => requestAnimationFrame(() => resolve()));
        el.removeEventListener('focus', onFocus);
        const now = document.activeElement;
        if (got && now && now !== el && now !== document.body && now !== document.documentElement) found.push(id);
      }
      if (before && before !== document.body) before.focus({ preventScroll: true });
      else if (document.activeElement) document.activeElement.blur();
      return found;
    },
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
      // UI-WA-61: in dialog mode only the judged area and what is inside it are candidates.
      return stops().filter((el) => area === null || area.contains(el)).map((el) => ({
        id: idOf(el),
        target: targetOf(el),
        // UI-WA-64: only tabindex="0" can make a focus guard.
        stop: el.getAttribute('tabindex') === '0',
        // A radio button counts as reached when any radio button of its group is (UI-WA-9).
        group: el.localName === 'input' && el.type === 'radio' && el.name !== '' ? `${el.form ? Array.from(document.forms).indexOf(el.form) : -1}|${el.name}` : null,
      }));
    },
    snapshot() {
      const a = document.activeElement;
      // UI-WA-36: the dialog walk names where focus stands, `body` when nothing is focused.
      if (!a || a === document.body || a === document.documentElement) return dialog || modal !== null ? { kind: 'body', target: 'body' } : { kind: 'body' };
      const root = rootEl();
      if (modal !== null) {
        // UI-WA-61, UI-WA-63: passing through the modal outside the judged area, or out of the modal (target from body).
        if (!area.contains(a)) return modal.contains(a) ? { kind: 'modal', id: idOf(a) } : { kind: 'outside', id: idOf(a), target: targetOf(a, document.body) };
      } else if (!root.contains(a)) return dialog ? { kind: 'outside', target: targetOf(a) } : { kind: 'outside' };
      const r = a.getBoundingClientRect();
      return { kind: 'inside', id: idOf(a), target: targetOf(a), box: { x: r.left, y: r.top, width: r.width, height: r.height } };
    },
    rootTarget() { const r = rootEl(); return r === null ? null : targetOf(r); },
    blur() { if (document.activeElement) document.activeElement.blur(); },
    refocus(id) { known[id].focus({ preventScroll: true }); },
  };
}

const nextFrame = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));

// UI-WA-9..11: presses Tab from the document start and judges each element focus lands on. Returns the targets of
// the interactive elements never reached, of the elements reached without a visible focus, and of the trap.
// `dialog` (UI-WA-35, UI-WA-36): `rootMark` tags a dialog element; the walk starts from the element focused now, ends when
// Tab lands on an element already visited, and names focus that stands outside the dialog (`focusEscaped`). `isScreen`
// asks for `empty` (UI-WA-37), which a story never gets. A walk that is neither is a story's: its focus guards are no
// finding (UI-WA-64), and with a modal element it runs in dialog mode (UI-WA-60..63). `emulatesFocus` (UI-WA-57): the story
// paints its focus look without real focus, so the captures of UI-WA-10 can be equal where nothing is wrong and are not compared.
async function walk(p, page, viewport, rootMark, { dialog = false, isScreen = false, emulatesFocus = false } = {}) {
  await page.evaluate(installAgent, { mark: rootMark, temp: `data-${p.name}-temp`, dialog });
  // A dialog is walked from where the steps left focus: opening a dialog moves focus into it.
  if (!dialog) await page.evaluate(() => window.__uiA11y.reset());
  const story = !dialog && !isScreen && rootMark !== null;
  const modal = story && await page.evaluate(() => window.__uiA11y.modalStory());
  const interactive = await page.evaluate(() => window.__uiA11y.interactive());
  const visited = new Set();
  const notVisible = [];
  let presses = 0;
  let released = false;
  let trap = null;
  let focusEscaped = null;
  // The element focused when a dialog walk starts: visited, but judged only when Tab comes back to it, since script
  // focus after a pointer click may legitimately show no ring.
  let startId = null;
  // UI-WA-64: every element a Tab press was seen to hold focus on, wherever it is; never cleared.
  const held = new Set();

  const tab = async () => {
    await page.keyboard.press('Tab');
    await nextFrame(page);
    presses++;
    const snap = await page.evaluate(() => window.__uiA11y.snapshot());
    if (snap.id !== undefined) held.add(snap.id);
    return snap;
  };
  // UI-WA-10: the box extended by 8 px, captured focused and again blurred; equal pixels mean no visible focus.
  const judgeFocus = async (snap) => {
    if (emulatesFocus) return;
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

  // UI-WA-61: the presses that only bring focus to the judged area of a modal story: where they stood, to see them loop, and
  // whether one Escape was already spent to get past a control that holds Tab.
  const sought = new Set();
  let entered = false;
  let seekReleased = false;
  // UI-WA-63: where focus left the modal of a story past a guard. Apart from `focusEscaped`, which is a screen's.
  let leak = null;

  const heldNever = (id) => !held.has(id);
  const guardsAmong = async (ids) => (ids.length === 0 ? [] : page.evaluate((list) => window.__uiA11y.guards(list), ids));
  // The elements of `interactive` that Tab has not reached; a focus guard of a story is none (UI-WA-64).
  const unreached = async () => {
    const reached = new Set(interactive.filter((e) => e.group !== null && visited.has(e.id)).map((e) => e.group));
    const rest = interactive.filter((e) => !visited.has(e.id) && !(e.group !== null && reached.has(e.group)));
    if (!story) return rest;
    const guards = new Set(await guardsAmong(rest.filter((e) => e.stop && heldNever(e.id)).map((e) => e.id)));
    return rest.filter((e) => !guards.has(e.id));
  };
  // UI-WA-63: a guard anywhere inside the element root makes leaving the modal a leak.
  const guardInPlay = async () => {
    const candidates = await page.evaluate(() => window.__uiA11y.rootStops());
    return (await guardsAmong(candidates.filter(heldNever))).length > 0;
  };

  let capped = false;
  if (dialog) {
    const start = await page.evaluate(() => window.__uiA11y.snapshot());
    if (start.kind === 'inside') { startId = start.id; visited.add(start.id); } else focusEscaped = start.target;
  }
  while (focusEscaped === null) {
    if (presses >= MAX_TABS) {
      // UI-WA-11: 200 presses that all landed on new elements are a walk cut off, not a trap.
      capped = true;
      break;
    }
    let snap = await tab();
    if (dialog) {
      // UI-WA-35, UI-WA-36: leaving the dialog is a finding, cycling back inside it is the end of a modal's walk.
      if (snap.kind !== 'inside') { focusEscaped = snap.target; break; }
      if (visited.has(snap.id)) {
        if (snap.id === startId && interactive.some((e) => e.id === startId)) await judgeFocus(snap);
        break;
      }
      visited.add(snap.id);
      await judgeFocus(snap);
      continue;
    }
    if (modal) {
      if (!entered && snap.kind !== 'inside') {
        const key = snap.kind === 'modal' ? snap.id : snap.target;
        if (!sought.has(key)) { sought.add(key); continue; }
        // Back where it was without reaching the area: one Escape, as for a trap (UI-WA-11), then give up.
        if (seekReleased) break;
        seekReleased = true;
        sought.clear();
        await page.keyboard.press('Escape');
        continue;
      }
      entered = true;
      // UI-WA-63: leaving the modal ends the walk, and is a finding only with a guard in play.
      if (snap.kind !== 'inside' && snap.kind !== 'modal') {
        if (await guardInPlay()) leak = snap.target;
        break;
      }
      // UI-WA-62: cycling inside the modal is the expected end; with a control still unreached, one Escape and Tab first.
      if (visited.has(snap.id)) {
        if (released || (await unreached()).length === 0) break;
        snap = await release();
        if ((snap.kind !== 'inside' && snap.kind !== 'modal') || visited.has(snap.id)) break;
      }
      visited.add(snap.id);
      if (snap.kind === 'inside') await judgeFocus(snap);
      continue;
    }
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

  // UI-WA-10, UI-WA-11: a walk cut off at its cap did not walk the elements after it, so none is reported unreachable.
  // A walk that focus left (UI-WA-36) did not walk the rest of the dialog, so none of it is reported unreachable.
  const unreachable = capped || focusEscaped !== null || leak !== null ? [] : (await unreached()).map((e) => e.target);
  // UI-WA-37: no element reached by Tab and none to reach in the root. The element a dialog walk started on does not count.
  const empty = isScreen && interactive.length === 0 && [...visited].every((id) => id === startId);
  // cutOff: the number of elements reached when the walk was cut off at the cap, else null (UI-WA-26).
  return { unreachable, notVisible, trap, cutOff: capped ? visited.size : null, focusEscaped, leak, empty };
}

// ---------------------------------------------------------------------------
// The checks of one open page (UI-WA-6, UI-WA-9)
// ---------------------------------------------------------------------------

function loadAxeBuilder() {
  const attempts = [() => require('@axe-core/playwright'), () => require(require.resolve('@axe-core/playwright', { paths: [uiRoot.packageLookupDir()] }))];
  let last = null;
  for (const attempt of attempts) {
    try { return attempt().AxeBuilder; } catch (e) { last = e; }
  }
  throw new AxeError(`the accessibility scan cannot start: @axe-core/playwright is not installed (${last.code || last.message}); install @axe-core/playwright and axe-core at the versions of the table in the README of the layer`);
}

const targetText = (target) => target.map((t) => (Array.isArray(t) ? t.join(' ') : String(t))).join(' >> ');

// Runs axe and the keyboard walk on the page. `rootMark` is the attribute that tags the root element
// of a story; null stands for the whole document of a screen. `screen` is null for a story and, for a screen state,
// {dialogMark, dialogMissing}: the attribute that tags the dialog element (null without a `dialog`) and whether the
// selector found none (UI-WA-33), in which case axe still runs and the walk does not. `story` holds the options of a story.
async function checkOpenPage(p, page, viewport, rootMark, screen = null, story = {}) {
  const AxeBuilder = loadAxeBuilder();
  let builder = new AxeBuilder({ page }).withTags(TAGS);
  if (rootMark !== null) builder = builder.include(`[${rootMark}]`);
  const raw = await builder.analyze();
  const violations = [];
  for (const v of raw.violations) for (const node of v.nodes) violations.push({ rule: v.id, target: targetText(node.target) });
  if (screen !== null && screen.dialogMissing) {
    return { violations, raw, keyboard: { unreachable: [], notVisible: [], trap: null, cutOff: null, focusEscaped: null, escapeNotClosed: null, empty: false, dialogMissing: true } };
  }
  const dialog = screen !== null && screen.dialogMark !== null;
  const keyboard = await walk(p, page, viewport, dialog ? screen.dialogMark : rootMark, { dialog, isScreen: screen !== null, emulatesFocus: story.emulatesFocus === true });
  keyboard.escapeNotClosed = null;
  return { violations, raw, keyboard };
}

// ---------------------------------------------------------------------------
// The default driver: headless Chromium (UI-WA-6, UI-WA-19)
// ---------------------------------------------------------------------------

// UI-WA-33: waits up to `timeoutMs` for a visible element that matches `selector` and tags the first one with the attribute
// `mark`. Returns 'found'; 'missing' when a valid selector matched no visible element in time (the finding DIALOG-MISSING);
// or 'failed' when the browser rejected the selector or failed in any other way while the dialog was looked for, which is
// SCREEN-FAILED and never a pass. The locator, not querySelector, reads the selector, so it means what it means in a step.
async function tagDialog(page, selector, mark, timeoutMs = STEP_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  const matches = page.locator(selector);
  try {
    for (;;) {
      const n = await matches.count();
      for (let i = 0; i < n; i++) {
        if (await matches.nth(i).isVisible()) {
          await matches.nth(i).evaluate((el, attr) => el.setAttribute(attr, ''), mark);
          return 'found';
        }
      }
      if (Date.now() >= deadline) return 'missing';
      await page.waitForTimeout(100);
    }
  } catch (_) {
    return 'failed';
  }
}

// A driver is { openStory(storyId) -> {ds, state}, checkStory(ds, worker, {emulatesFocus}) -> result|null, checkUrl(url, ds) -> result|null,
// checkScreen(baseUrl, screen) -> {failed}|result, close() }; a result is {violations: [{rule, target}], raw,
// keyboard: {unreachable, notVisible, trap}}; takeBlocked() -> [{url, where}], the requests aborted since the last call
// (UI-WA-24). `runScan` knows nothing else about the browser.
// appOrigin: the origin of the application's base URL, or null; its requests are allowed besides 127.0.0.1 and the local schemes.
// True when the promise settles (either way) within `ms`; false on expiry. The timer is always cleared. A promise that
// rejects counts as settled: the caller reads the failure from the promise itself.
async function settlesWithin(promise, ms) {
  let timer;
  const expiry = new Promise((resolve) => { timer = setTimeout(() => resolve(false), ms); });
  try {
    return await Promise.race([promise.then(() => true, () => true), expiry]);
  } finally {
    clearTimeout(timer);
  }
}

// UI-WA-19: the requests of a page in flight, and when the last one started or ended. Attached right after the page is
// created, so a request made while the document loads is counted. A failed (aborted) request ends like a finished one.
function trackRequests(page) {
  const open = new Set();
  const state = { lastChange: Date.now(), inFlight: () => open.size };
  const started = (r) => { open.add(r); state.lastChange = Date.now(); };
  const ended = (r) => { open.delete(r); state.lastChange = Date.now(); };
  page.on('request', started);
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  return state;
}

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

// UI-WA-19: true when, for SETTLE_QUIET_MS together, no request is in flight and the DOM has had no mutation, before
// `deadline` (the end of the 10 s of the state, SETTLE_TIMEOUT_MS after its load, shared with the settle of fonts and images
// that runs first); false when that does not happen. One condition, so a request that starts after the page went quiet
// restarts the window. The DOM side is a MutationObserver of the page that keeps the time of the last mutation; a
// navigation (a redirect) discards it, and it is installed again with a fresh window.
async function waitSettled(page, requests, deadline) {
  while (Date.now() < deadline) {
    let domQuietMs = 0;
    try {
      const answer = await raceDeadline(page.evaluate(() => {
        if (window.__uiA11ySettle === undefined) {
          const s = { last: performance.now() };
          new MutationObserver(() => { s.last = performance.now(); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
          Object.defineProperty(window, '__uiA11ySettle', { value: s });
        }
        return performance.now() - window.__uiA11ySettle.last;
      }), deadline);
      if (answer === EXPIRED) return false;
      domQuietMs = answer;
    } catch (_) { /* the page is navigating: the context is gone, ask again */ }
    const netQuietMs = requests.inFlight() > 0 ? 0 : Date.now() - requests.lastChange;
    if (domQuietMs >= SETTLE_QUIET_MS && netQuietMs >= SETTLE_QUIET_MS) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}

// setupTimeoutMs: the bound of a `setup` script, SETUP_TIMEOUT_MS unless a test of the driver narrows it.
// workers: how many story pages the driver keeps (UI-LAY-8). A story is opened and checked on the page of one worker, the number the
// caller passes as `worker` to openStory and checkStory (0 when it passes none); each worker's page is in a browser context of its
// own. A screen state opens a fresh context of its own whatever the worker (UI-WA-27); the worker that takes it (the third argument of
// checkScreen, optional) first closes its story page, so the pages alive never exceed the worker count (UI-LAY-10): the page is made
// again if the worker opens another story.
async function createDriver(p, { viewport, storybookDir, appOrigin, setupTimeoutMs = SETUP_TIMEOUT_MS, workers = 1 }) {
  const rootMarkAttr = `data-${p.name}-root`;
  const browser = await browserLib.launch();
  const server = browserLib.lazyServer(storybookDir);
  try {
    // Every aborted request is kept with the state it was made for; the label of a story is completed once its
    // parameters are read. The label is the worker's own, so a request is never charged to the state of another page.
    let blocked = [];
    const pages = [];
    const makeWorker = async () => {
      const w = { label: { text: 'startup' } };
      const context = await browserLib.newContext(browser, viewport, {
        allowOrigin: appOrigin || null,
        onBlocked: (url) => blocked.push({ url, label: w.label }),
      });
      w.context = context;
      w.page = await context.newPage();
      return w;
    };
    // The page of worker 0 is made now, as the one page of the serial driver was; the others on their first story.
    pages[0] = await makeWorker();
    const workerOf = async (worker) => {
      if (worker >= workers) throw new RangeError(`worker ${worker} is outside the ${workers} the driver was made for`);
      if (pages[worker] === undefined) pages[worker] = await makeWorker();
      return pages[worker];
    };
    // With `wait`, a root that is absent is waited for (UI-WEB-65, browserLib.waitForRoot); null only after that.
    const checkRoot = async (w, ds, wait, story) => {
      const { page } = w;
      const { rootWaitMs } = w;
      w.rootWaitMs = undefined;
      const root = wait === true ? await browserLib.waitForRoot(page, ds, p.rootAttr, { hideToggle: true, rootWaitMs }) : await browserLib.findRoot(page, ds, p.rootAttr);
      if (root === null) return null;
      await root.evaluate((el, mark) => el.setAttribute(mark, ''), rootMarkAttr);
      return checkOpenPage(p, page, viewport, rootMarkAttr, null, story);
    };
    const settleStep = async (pg) => {
      try { await pg.waitForLoadState('load', { timeout: STEP_TIMEOUT_MS }); } catch (_) { /* the page did not navigate */ }
      await browserLib.settle(pg);
      await nextFrame(pg);
    };
    return {
      async openStory(storyId, worker = 0) {
        const w = await workerOf(worker);
        const { page } = w;
        const { url } = await server.get();
        w.label = { text: `story ${storyId}` };
        const label = w.label;
        await page.goto(`${url}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`);
        // Storybook marks the body when the story is shown or when it failed to render.
        await page.waitForSelector('body.sb-show-main, body.sb-show-errordisplay', { state: 'attached', timeout: STORY_TIMEOUT_MS });
        if ((await page.$('body.sb-show-errordisplay')) !== null) throw new browserLib.BrowserError(`the story ${storyId} failed to render`);
        // UI-WA-55: the story is waited for (content, completed render with its play, quiet DOM) before it is settled, scanned and walked;
        // what is left of the 10 s shared with the root wait goes to checkStory.
        w.rootWaitMs = (await browserLib.waitForStoryRendered(page, storyId)).rootWaitMs;
        await browserLib.settle(page, { hideToggle: true });
        const params = await page.evaluate((attrs) => ({
          ds: document.body.getAttribute(attrs.ds),
          state: document.body.getAttribute(attrs.state),
        }), p.storyAttrs);
        if (params.ds && params.state) label.text = `${params.ds} ${params.state}`;
        return params.ds && params.state ? params : { ds: null, state: null };
      },
      async checkStory(ds, worker = 0, story = {}) { return checkRoot(await workerOf(worker), ds, true, story); },
      async checkUrl(url, ds) {
        const w = await workerOf(0);
        w.label = { text: `self-test ${ds}` };
        await w.page.goto(url);
        await browserLib.settle(w.page, { hideToggle: true });
        return checkRoot(w, ds);
      },
      async checkScreen(baseUrl, screen, worker) {
        if (worker !== undefined && pages[worker] !== undefined) {
          const idle = pages[worker];
          delete pages[worker];
          // The page held the last story only; whatever it still requests is of no state of the run.
          await idle.context.close().catch(() => {});
        }
        const label = { text: `screen ${screen.id}` };
        // UI-WA-27: every state gets a browser context of its own, so a cookie, web storage or service worker set by the
        // `setup` or the steps of one state never reaches the next state or screen. The same blocked-request rule applies.
        const stateContext = await browserLib.newContext(browser, viewport, {
          allowOrigin: appOrigin || null,
          onBlocked: (url) => blocked.push({ url, label }),
        });
        try {
          const sp = await stateContext.newPage();
          const requests = trackRequests(sp);
          let response;
          try {
            response = await sp.goto(`${baseUrl}${screen.path}`, { waitUntil: 'load' });
          } catch (e) {
            // No answer at all is a failed run, not a status: the application is not what the config says it is.
            throw new browserLib.BrowserError(`the screen ${screen.id} cannot be opened at ${baseUrl}${screen.path}: ${String(e.message).split('\n')[0]}`);
          }
          if (response !== null && response.status() >= 400) return { failed: `status ${response.status()}` };
          // UI-WA-19 UI-WA-47: with no setup the page must settle before the scan, else the screen could not be checked and is not
          // scanned; one deadline of 10 s covers the settle of fonts and images and the wait for quiet, so a page that is blocked from
          // the start ends as the same finding. A setup is the declared readiness and skips the wait.
          if (screen.setup === null || screen.setup === undefined) {
            const deadline = Date.now() + SETTLE_TIMEOUT_MS;
            if ((await raceDeadline(browserLib.settle(sp), deadline)) === EXPIRED || !(await waitSettled(sp, requests, deadline))) return { failed: 'settle' };
          } else {
            await browserLib.settle(sp);
          }
          // UI-WA-28: the script of the consumer runs in the page after the load, before the steps, and is bounded. The
          // text is sent as an expression, not built with the Function constructor in the page, so a content security
          // policy that forbids eval does not stop it.
          if (screen.setup !== null && screen.setup !== undefined) {
            const arg = { screen: screen.screen, state: screen.state, path: screen.path };
            let error = null;
            const run = sp.evaluate(`(async function () {\n${screen.setup}\n}).call(undefined, ${JSON.stringify(arg)})`).catch((e) => { error = e; });
            // UI-WA-30: a script that does not settle in time is the same finding as one that throws. It stays pending in
            // the page; closing the context below ends it.
            if (!(await settlesWithin(run, setupTimeoutMs)) || error !== null) return { failed: 'setup' };
            await settleStep(sp);
          }
          for (let i = 0; i < screen.steps.length; i++) {
            const step = screen.steps[i];
            try {
              if ('click' in step) {
                const target = sp.locator(step.click).first();
                await target.waitFor({ state: 'visible', timeout: STEP_TIMEOUT_MS });
                await target.click({ timeout: STEP_TIMEOUT_MS });
              } else if ('fill' in step) {
                const target = sp.locator(step.fill).first();
                await target.waitFor({ state: 'visible', timeout: STEP_TIMEOUT_MS });
                await target.fill(step.value, { timeout: STEP_TIMEOUT_MS });
              } else {
                await sp.keyboard.press(step.press);
              }
            } catch (_) {
              return { failed: `step ${i + 1}` };
            }
            await settleStep(sp);
          }
          if (screen.dialog === undefined || screen.dialog === null) return await checkOpenPage(p, sp, viewport, null, { dialogMark: null, dialogMissing: false });
          // UI-WA-33: the first visible element the selector matches is the dialog. None within 10 s is a missing dialog
          // (axe still runs, the keyboard checks do not); a selector the browser rejects, or any browser failure while it is
          // looked for, is a screen that could not be checked, as for a step.
          const dialogMark = `data-${p.name}-dialog`;
          const found = await tagDialog(sp, screen.dialog, dialogMark);
          if (found === 'failed') return { failed: 'dialog' };
          if (found === 'missing') return await checkOpenPage(p, sp, viewport, null, { dialogMark, dialogMissing: true });
          const result = await checkOpenPage(p, sp, viewport, null, { dialogMark, dialogMissing: false });
          // UI-WA-36: one Escape after the walk, whatever ended it; a dialog element still visible is not closed.
          const dialogTarget = await sp.evaluate(() => window.__uiA11y.rootTarget());
          await sp.keyboard.press('Escape');
          await settleStep(sp);
          if (await sp.locator(`[${dialogMark}]`).first().isVisible()) result.keyboard.escapeNotClosed = dialogTarget;
          return result;
        } finally {
          await stateContext.close();
        }
      },
      takeBlocked() {
        const taken = blocked.map((b) => ({ url: b.url, where: b.label.text }));
        blocked = [];
        return taken;
      },
      async close() {
        await server.close();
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

// `where` is `<component> <ID> <state>` for a story and `- screen <id>` for a screen. `screen` is {dialog, allowEmpty} of
// the screen state, or null for a story: `DIALOG-MISSING` (UI-WA-33), `DIALOG-ESCAPE-NOT-CLOSED` (UI-WA-36) and
// `KEYBOARD-EMPTY` (UI-WA-37) belong to screens, and a story result carries none of them. A story writes `DIALOG-FOCUS-ESCAPED`
// only for its `leak`, a modal that lets focus leave past a guard (UI-WA-63).
function resultLines(where, result, screen = null) {
  const lines = [];
  const k = result.keyboard;
  if (k.leak) lines.push(`DIALOG-FOCUS-ESCAPED ${where} ${k.leak}`);
  if (screen !== null) {
    if (k.dialogMissing) lines.push(`DIALOG-MISSING ${where} ${screen.dialog}`);
    if (k.focusEscaped) lines.push(`DIALOG-FOCUS-ESCAPED ${where} ${k.focusEscaped}`);
    if (k.escapeNotClosed) lines.push(`DIALOG-ESCAPE-NOT-CLOSED ${where} ${k.escapeNotClosed}`);
    if (k.empty && screen.allowEmpty !== true) lines.push(`KEYBOARD-EMPTY ${where}`);
  }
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

// UI-WA-42: the printed routes; a file that holds no route or a malformed line is a failed run (exit 1), never a pass.
function readRoutes(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { throw new UsageError(`--routes ${JSON.stringify(file)} is unreadable: ${e.message}`); }
  try { return parseRoutes(text); } catch (e) {
    if (e instanceof RoutesError) throw new core.FailError(e.message);
    throw e;
  }
}

function artifactFile(outDir, parts) {
  return path.join(outDir, 'axe', ...parts);
}

// Returns {lines, count}: the sorted finding lines and the number of states (stories and screens) checked.
// o.workers: the page count of UI-LAY-8 (the command reads it from the environment; a caller that passes none gets the serial run).
async function runScan(p, o, createDriverFn) {
  const cfg = p.loadConfig(o.root);
  const outDir = uiRoot.dirPath(o.root, o.out);
  // UI-RNA-12, UI-SCB-2: the gate writes to --out too, so it refuses the baselines folder of any entity as compare does.
  core.assertOutOutsideBaselines(o.root, o.out);
  const ids = readIds(p, uiRoot.argPath(o.root, o.elements));
  const findings = [];
  // UI-WA-41: the route check needs the config and the printed routes only, so it is settled before any browser starts.
  if (o.routes) findings.push(...routeFindings(readRoutes(uiRoot.argRef(o.root, o.routes)), cfg.screens));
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

  // UI-WA-44: with nothing to open (route coverage on, no element, no screen) no browser is started.
  // UI-LAY-11: the count is read where a browser opens, so a run that opens nothing never reads it; still before the browser starts.
  const opens = ids.length > 0 || cfg.screens.length > 0;
  const workers = !opens || o.workers !== undefined ? (o.workers === undefined ? 1 : o.workers) : (o.readWorkers ? o.readWorkers() : 1);
  const driver = !opens ? null : await createDriverFn({ viewport: cfg.viewport, storybookDir: uiRoot.dirPath(o.root, o.storybook, o.root), root: o.root, appOrigin, workers });
  try {
    // The work in the serial order: every story of the components of the run's elements, then every state of every listed screen.
    // Up to `workers` items run at once, each story on the page of one worker and each screen state in a fresh context of its own
    // (UI-WA-53, UI-WA-27); the results are merged in this order, so the findings, the files and the exit code are those of the serial
    // run, and a failed run names the first item of the order that failed (UI-LAY-10).
    const work = [];
    let wanted = null;
    let map = null;
    let palette = null;
    const covered = new Set();
    if (ids.length > 0) {
      ({ map, palette } = project);
      wanted = new Set(ids);
      // The story files of the components that declare an element of the run, each story opened once.
      const components = new Set();
      for (const id of ids) for (const c of (map.elements[id] || { components: [] }).components) components.add(c);
      const index = components.size > 0 ? core.readStoryIndex(uiRoot.dirPath(o.root, o.storybook, o.root)) : [];
      for (const component of [...components].sort(cmp)) {
        for (const story of core.storyFilesOf(component, index)) work.push({ story, component });
      }
    }
    for (const screen of cfg.screens) {
      // The text of the script is read once per screen; the config reader checked that the file exists (UI-WA-29).
      let setup = null;
      if (screen.setup !== undefined) {
        try { setup = fs.readFileSync(path.join(o.root, ...screen.setup.split('/')), 'utf8'); } catch (e) { throw new UsageError(`screen ${screen.id}: setup ${screen.setup} cannot be read: ${e.message}`); }
      }
      for (const state of statesOf(screen)) work.push({ screen, state, setup });
    }
    const runStory = async ({ story, component }, worker) => {
      const out = { findings: [], count: 0, cutOff: null, covered: null };
      const params = await driver.openStory(story.id, worker);
      if (!params.ds || !wanted.has(params.ds)) return out;
      if (!map.elements[params.ds].components.includes(component)) return out;
      // UI-WA-67: a story that names a state with no visual is a finding, and is neither scanned nor walked nor counted.
      const hidden = core.noVisualStoryLines(palette, story.importPath, params, Boolean(p.combinations));
      if (hidden.length > 0) { out.findings.push(...hidden); return out; }
      // UI-WA-2, UI-WEB-267: with combinations (the web layer) the state of a story is the set of names it holds, and a combination story
      // of two or more distinct names is checked like a state story under its token; one that names an undeclared state is not checked.
      let state = params.state;
      let combination = false;
      let shown = [state];
      if (p.combinations) {
        const names = core.stateNames(params.state);
        if (names === null) return out;
        const c = core.combinationOf(palette.get(params.ds), names);
        if (c === null) return out;
        state = c.token;
        shown = c.names;
        combination = names.length > 1;
      }
      if (!palette.get(params.ds).states.some((s) => s.name === state) && !combination) return out;
      // A combination covers no state: it has no MISSING-STORY of its own (UI-WEB-269).
      if (!combination) out.covered = `${component}\n${params.ds}\n${state}`;
      // UI-WA-57, UI-WA-58: a story that holds a state which emulates focus, alone or in a combination, has no focus to compare.
      const emulatesFocus = palette.get(params.ds).states.some((s) => s.emulatesFocus === true && shown.includes(s.name));
      const result = await driver.checkStory(params.ds, worker, { emulatesFocus });
      if (result === null) { out.findings.push(`NO-ROOT ${story.importPath} ${params.ds} ${state}`); return out; }
      out.count = 1;
      out.findings.push(...resultLines(`${component} ${params.ds} ${state}`, result));
      if (result.keyboard.cutOff !== null && result.keyboard.cutOff !== undefined) out.cutOff = `${params.ds} ${state} ${result.keyboard.cutOff}`;
      core.write(artifactFile(outDir, [...component.split('/'), params.ds, `${state}.json`]), JSON.stringify(result.raw, null, 2));
      return out;
    };
    const runScreen = async ({ screen, state, setup }, worker) => {
      const out = { findings: [], count: 1, cutOff: null, covered: null };
      // UI-WA-32: `id` is what a finding writes for the screen: the bare id, or <id>/<state-name>.
      const id = state.name === null ? screen.id : `${screen.id}/${state.name}`;
      const result = await driver.checkScreen(baseUrl, { id, screen: screen.id, state: state.name, path: state.path, steps: state.steps, setup, dialog: state.dialog, allowEmpty: state.allowEmpty === true }, worker);
      if (result.failed !== undefined) { out.findings.push(`SCREEN-FAILED - screen ${id} ${result.failed}`); return out; }
      out.findings.push(...resultLines(`- screen ${id}`, result, { dialog: state.dialog, allowEmpty: state.allowEmpty === true }));
      if (result.keyboard.cutOff !== null && result.keyboard.cutOff !== undefined) out.cutOff = `screen ${id} ${result.keyboard.cutOff}`;
      core.write(artifactFile(outDir, state.name === null ? ['screens', `${screen.id}.json`] : ['screens', screen.id, `${state.name}.json`]), JSON.stringify(result.raw, null, 2));
      return out;
    };
    const done = await runPool(work.length, workers, (i, worker) => (work[i].story !== undefined ? runStory(work[i], worker) : runScreen(work[i], worker)));
    for (const r of done) {
      findings.push(...r.findings);
      count += r.count;
      if (r.cutOff !== null) cutOffs.push(r.cutOff);
      if (r.covered !== null) covered.add(r.covered);
    }
    if (ids.length > 0) {
      for (const id of ids) {
        for (const state of palette.get(id).states) {
          if (state.noVisual) continue; // UI-WA-67: no story is expected
          for (const component of (map.elements[id] || { components: [] }).components) {
            if (!covered.has(`${component}\n${id}\n${state.name}`)) findings.push(core.debtMissingStory(map, component, id, state.name, o.release) || `MISSING-STORY ${component} ${id} ${state.name}`);
          }
        }
      }
    }
    // UI-WA-24: the aborted requests are part of the artifact, one line each: <url> <where>.
    const blocked = driver !== null && typeof driver.takeBlocked === 'function' ? driver.takeBlocked() : [];
    core.write(path.join(outDir, BLOCKED_FILE), sortedUnique(blocked.map((b) => `${b.url} ${b.where}`)).map((l) => `${l}\n`).join(''));
    // UI-WA-26: a walk cut off at the cap is no finding but never silent; the file exists only when one was.
    fs.rmSync(path.join(outDir, CUT_OFF_FILE), { force: true });
    if (cutOffs.length > 0) core.write(path.join(outDir, CUT_OFF_FILE), sortedUnique(cutOffs).map((l) => `${l}\n`).join(''));
  } finally {
    if (driver !== null) await driver.close();
  }
  return { lines: sortedUnique(findings), count };
}

// UI-WA-7: the findings, one per line, with exit 1; with none the single OK line. UI-WA-46: debt lines are printed but are
// no finding, so a run with only such lines prints them and then the OK line and exits 0.
function renderScan(p, { lines, count }) {
  const failing = lines.some((l) => !core.isDebtLine(l));
  const head = lines.length > 0 ? lines.join('\n') + '\n' : '';
  if (failing) return { text: head, status: 1 };
  return { text: `${head}${p.name}: OK (${count} states)\n`, status: 0 };
}

function cmdCheckRoutes(o) {
  readRoutes(uiRoot.argRef(o.root, o.routes));
  return 0;
}

async function cmdScan(p, o) {
  const out = renderScan(p, await runScan(p, Object.assign({}, o, { readWorkers: () => readWorkerCount(process.env, UsageError) }), (opts) => createDriver(p, opts)));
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
  'screen with a fill step': ['AXE button-name'],
  'screen changed by a setup script': ['AXE button-name'],
  'screen whose setup throws': ['SCREEN-FAILED setup'],
  'correct modal dialog': [],
  'dialog that lets focus leave': ['DIALOG-FOCUS-ESCAPED'],
  'dialog that opens without taking focus': ['DIALOG-FOCUS-ESCAPED'],
  'dialog that Escape does not close': ['DIALOG-ESCAPE-NOT-CLOSED'],
  'dialog selector that matches nothing': ['DIALOG-MISSING'],
  'dialog selector the browser rejects': ['SCREEN-FAILED dialog'],
  'dialog whose start element has no focus ring': ['KEYBOARD-FOCUS-NOT-VISIBLE'],
  'dialog with no interactive element and focus on a container': ['KEYBOARD-EMPTY'],
  'screen with no interactive element': ['KEYBOARD-EMPTY'],
  'screen with no interactive element and allowEmpty': [],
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
    const screen = async (label, id, file, steps, setup = null, checks = {}) => {
      const state = { dialog: checks.dialog, allowEmpty: checks.allowEmpty === true };
      const result = await driver.checkScreen(server.url, { id, screen: id, state: null, path: `/${file}`, steps, setup, dialog: state.dialog, allowEmpty: state.allowEmpty });
      got[label] = result.failed !== undefined ? [`SCREEN-FAILED ${result.failed}`] : resultLines(`- screen ${id}`, result, state).map(signature);
    };
    await screen('broken screen', 'broken', 'screen-broken.html', [{ click: '#reveal' }]);
    await screen('clean screen', 'clean', 'screen-clean.html', []);
    await screen('screen with a step that matches nothing', 'missing-step', 'screen-clean.html', [{ click: '#nothing-matches-this' }]);
    await screen('screen with a fill step', 'fill', 'screen-fill.html', [{ fill: '#field', value: 'typed' }]);
    await screen('screen changed by a setup script', 'setup-changes', 'screen-clean.html', [], fixtures.setups.changes);
    await screen('screen whose setup throws', 'setup-throws', 'screen-clean.html', [], fixtures.setups.throws);
    // UI-WA-34: the dialog checks and the empty walk; the dialog pages open on the click of #open.
    const open = [{ click: '#open' }];
    await screen('correct modal dialog', 'dialog-modal', 'dialog-modal.html', open, null, { dialog: '#dialog' });
    await screen('dialog that lets focus leave', 'dialog-leak', 'dialog-leak.html', open, null, { dialog: '#dialog' });
    await screen('dialog that opens without taking focus', 'dialog-no-focus', 'dialog-no-focus.html', open, null, { dialog: '#dialog' });
    await screen('dialog that Escape does not close', 'dialog-stuck', 'dialog-stuck.html', open, null, { dialog: '#dialog' });
    await screen('dialog selector that matches nothing', 'dialog-missing', 'screen-clean.html', [], null, { dialog: '#nothing-matches-this' });
    await screen('dialog selector the browser rejects', 'dialog-rejected', 'screen-clean.html', [], null, { dialog: '##' });
    await screen('dialog whose start element has no focus ring', 'dialog-start-no-ring', 'dialog-start-no-ring.html', open, null, { dialog: '#dialog' });
    await screen('dialog with no interactive element and focus on a container', 'dialog-container', 'dialog-container.html', open, null, { dialog: '#dialog' });
    await screen('screen with no interactive element', 'empty', 'screen-empty.html', []);
    await screen('screen with no interactive element and allowEmpty', 'empty-allowed', 'screen-empty.html', [], null, { allowEmpty: true });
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

const COMMANDS = ['scan', 'check-routes', 'self-test'];

function parseArgs(argv) {
  const o = { command: null, root: process.cwd(), elements: null, out: null, storybook: 'storybook-static', routes: null, release: false };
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
    else if (a === '--routes') o.routes = value(i++, a);
    else if (a === '--release') o.release = true;
    else if (a.startsWith('-')) throw new UsageError(`unknown option ${a}`);
    else if (o.command === null) o.command = a;
    else throw new UsageError(`unexpected argument ${JSON.stringify(a)}`);
  }
  if (!COMMANDS.includes(o.command)) throw new UsageError(`missing or unknown command ${JSON.stringify(o.command)} (one of: ${COMMANDS.join(', ')})`);
  if (!fs.existsSync(o.root) || !fs.statSync(o.root).isDirectory()) throw new UsageError(`--root ${JSON.stringify(o.root)} is not a directory`);
  // UI-ROOT-5: the project root is the application root, whichever directory the command starts in.
  o.root = uiRoot.appRootOf(o.root);
  if (o.release && o.command !== 'scan') throw new UsageError('--release belongs to scan only');
  if (o.command === 'scan') {
    if (o.elements === null) throw new UsageError('scan needs --elements <file> (the output of select)');
    if (o.out === null) throw new UsageError('scan needs --out <dir>');
  } else if (o.command === 'check-routes') {
    if (o.routes === null) throw new UsageError('check-routes needs --routes <file>');
    if (o.elements !== null || o.out !== null) throw new UsageError('check-routes takes only --routes');
  } else if (o.elements !== null || o.out !== null || o.routes !== null) {
    throw new UsageError('self-test takes no options');
  }
  return o;
}

async function main(p) {
  try {
    const o = parseArgs(process.argv.slice(2));
    process.exitCode = o.command === 'scan' ? await cmdScan(p, o) : o.command === 'check-routes' ? cmdCheckRoutes(o) : await cmdSelfTest(p);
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

module.exports = { bind, createDriver, resultLines, signature, settlesWithin, tagDialog, walk, TAGS, MAX_TABS, SETUP_TIMEOUT_MS };
