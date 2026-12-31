// ui-a11y-core.cjs — the accessibility gate of the platform layers that render in a browser: axe-core on the states of
// the elements of a run and on the listed screens of the application, and a keyboard walk of each. One implementation for
// stack/ui-web (the UI-WA facts) and stack/ui-react-native (the UI-RNA facts); each layer's `*-a11y.cjs` is a few lines that
// pass its profile to `bind`. Not a command: it is required. The specification of record is those fact sets; where
// this file and that contract differ, the contract wins.
//
//   <script> scan --elements <file> --out <dir> [--storybook <dir>] [--routes <file>] [--release] [--root <dir>]
//              [--screen-ids <file>] (a layer whose profile has `screenNarrowing` only: the web one)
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
// A story or screen state that does not open in time is opened once more; failing again it is a finding and the run goes on, and
// after 5 of them it stops (UI-LAY-15..17, ui-open.cjs).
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
const util = require('util');
const { pathToFileURL } = require('url');
const core = require('./ui-screenshots-core.cjs');
const { statesOf, parseRoutes, routeFindings, RoutesError } = require('./ui-screens.cjs');
const { UsageError, cmp } = require('./ui-linkage.cjs');
const { readWorkerCount, runPool } = require('./ui-workers.cjs');
const png = require('./ui-png.cjs');
const uiRoot = require('./ui-root.cjs');
const browserLib = require('./ui-browser.cjs');
const fixtures = require('./ui-a11y-fixtures.cjs');
const opening = require('./ui-open.cjs');
const records = require('./ui-run-record.cjs');

// UI-WA-6: exactly these rule tags; best-practice and experimental rules are not run.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MAX_TABS = 200;
// UI-WA-73: the Tab presses in a row that may stay on a native control with inner stops. Measured in the Chromium of the gate, as
// the landings on one control: date and time 4, month and week 3, datetime-local 7, a time or datetime-local with step="1" one
// more and with step="0.001" two more (the largest, 9), video with controls 1 without a source and up to 7 with one, audio with
// controls 2 and 6. Judging the focus look (blur, then focus) puts the focus back on the first stop.
const MAX_INNER_PRESSES = 20;
// UI-WA-75: the Tab presses in a row that may leave the focus on `body` in a native modal dialog before it counts as an escape.
// Measured in the headless Chromium of the gate (two buttons, a date input, a video, an iframe as the last control): 1 press
// between the last control and the first, which is the stop in the browser's own interface.
const MAX_BODY_PRESSES = 3;
// UI-WA-82: the longest one read of the element active inside a frame may take; a frame that does not answer is unreadable.
const FRAME_READ_TIMEOUT_MS = 5000;
// UI-WA-89: how often a focus look is compared again because the frame changed it meanwhile.
const MAX_LOOK_RETRIES = 3;
// UI-WA-83: the longest one call of the axe scan in a frame may take once the frame has shown that its scripts run; a large
// document takes longer to scan than to answer.
const FRAME_SCAN_TIMEOUT_MS = 30000;
// UI-WA-83: the longest a frame may take to show that its scripts run, and then to take in the axe source. A healthy frame of a loaded
// machine is slow to do both, and one left out is content not scanned; so the bound is that of a read (FRAME_READ_TIMEOUT_MS). A frame that
// says it runs no script is left out at once; one that says nothing and does not answer, such as an unloaded lazy frame, costs the bound,
// which all such frames of a page spend together.
const FRAME_PROBE_TIMEOUT_MS = 5000;
const FOCUS_MARGIN = 8;
const STEP_TIMEOUT_MS = 10000;
const { STORY_TIMEOUT_MS, EXPIRED, raceDeadline, underOwnLimit, limitPage, hasFrozen, answered } = browserLib;
// UI-WA-28: the longest a `setup` script may take to settle.
const SETUP_TIMEOUT_MS = 30000;
// UI-WA-19: a state with no `setup` is scanned once the network is idle and the DOM has had no mutation for SETTLE_QUIET_MS, the
// whole wait bounded by SETTLE_TIMEOUT_MS. Fixed constants: no environment variable, no config key.
const SETTLE_QUIET_MS = 300;
const SETTLE_TIMEOUT_MS = 10000;
const BLOCKED_FILE = 'blocked-requests.txt';
const CUT_OFF_FILE = 'walk-cut-off.txt';
const FRAMES_FILE = 'frames-not-scanned.txt';
const SELF_TEST_VIEWPORT = { width: 1280, height: 800 };

// UI-WA-102: the longest a browser context, a browser, its server or the watch of the kept results is waited for. A call of the browser
// driver that never settles would hold the job until the limit of its CI job. A healthy close takes well under a second.
const { CLOSE_TIMEOUT_MS } = opening;
// Why a state that ran into that limit while its requests were watched is not kept. The log of a run that keeps results names it.
const UNWATCHED = 'its requests could not be watched';
const UNJUDGED = 'its requests could not be judged in time';
// Set once something was given up: what is left of it may hold the process open after the run.
let gaveUp = false;

class AxeError extends browserLib.BrowserError {}
// A frame that did not answer within its bound. It is not waited for alone again in the same scan; only the pass that asks all frames
// for the axe source at once, after one did not take it in, asks it once more, which costs at most one bound.
class SilentFrameError extends AxeError {}

// ---------------------------------------------------------------------------
// In-page agent (UI-WA-9..11). Runs in the browser: it must stay self-contained (Playwright sends its source).
// ---------------------------------------------------------------------------

// dialog: the root is a dialog element of a screen (UI-WA-35), so a target is written from the body (UI-WA-20) and the focus
// outside the root is described, not only noticed.
// Open shadow roots are walked through (UI-WA-77..79): the DOM is read by the helpers below, never by
// `document.activeElement`, a query, `contains`, `closest` or `parentElement` of one tree alone. A closed shadow root is not
// reachable, so its host stays one element.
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
  // The elements of `scope` that match `selector`, in document order, with the content of an open shadow root right after its
  // host. A slotted element is a child in the tree that holds it, so it is listed there and only there (UI-WA-78).
  const deepAll = (selector, scope = document) => {
    const found = [];
    const visit = (tree) => {
      for (const el of tree.querySelectorAll('*')) {
        if (el.matches(selector)) found.push(el);
        if (el.shadowRoot !== null) visit(el.shadowRoot);
      }
    };
    visit(scope);
    return found;
  };
  // The innermost element holding focus, not the host that `document.activeElement` names.
  const activeElement = () => {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  };
  // UI-WA-78: the parent in the rendered tree: the slot of a slotted element, the host of a shadow root.
  const parentOf = (el) => el.assignedSlot || el.parentElement || (el.parentNode && el.parentNode.host) || null;
  const lineage = (el) => {
    const chain = [];
    for (let n = el; n !== null; n = parentOf(n)) chain.push(n);
    return chain;
  };
  const contains = (outer, el) => {
    if (outer === null) throw new Error('the tagged root element of the walk is gone');
    return lineage(el).includes(outer);
  };
  const delegates = (el) => el.shadowRoot !== null && el.shadowRoot.delegatesFocus;
  const rootEl = () => (mark ? document.querySelector(`[${mark}]`) || deepAll(`[${mark}]`)[0] || null : document.body);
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
  // UI-WA-79: from a shadow root the way goes to its host, never through a slot, and ends at the body when it meets no root.
  const targetOf = (el, root = dialog ? document.body : rootEl()) => {
    const trees = [[]];
    for (let n = el; n !== null;) {
      trees[0].unshift(stepOf(n));
      if (n === root || n === document.body) break;
      if (n.parentElement !== null) n = n.parentElement;
      else {
        n = n.parentNode.host || null;
        if (n !== null) trees.unshift([]);
      }
    }
    return trees.map((steps) => steps.join(' > ')).join(' >> ');
  };
  const rendered = (el) => el.getClientRects().length > 0 && window.getComputedStyle(el).visibility === 'visible';
  const negativeTabindex = (el) => Number.parseInt(el.getAttribute('tabindex'), 10) < 0;
  const interactiveNow = (el) => {
    const chain = lineage(el);
    if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true' || chain.some((n) => n.matches('[inert]'))) return false;
    if (negativeTabindex(el)) return false;
    // UI-WA-80: Tab skips all that a shadow host or a slot with a negative tabindex holds, slotted content included; an ordinary
    // ancestor excludes nothing. A closed shadow root cannot be seen from its host, so such a host is not recognised.
    if (chain.slice(1).some((n) => (n.shadowRoot !== null || n.localName === 'slot') && negativeTabindex(n))) return false;
    // Only the first summary of a details element is its toggle.
    if (el.localName === 'summary' && !(el.parentElement && el.parentElement.localName === 'details' && el.parentElement.querySelector(':scope > summary') === el)) return false;
    return rendered(el);
  };
  // Whether the element is rendered once the focus has just moved: a part shown or hidden with a CSS transition is still at the
  // start of it (`visibility` of before), so the transitions of the element and of what holds it are finished first. Those of
  // the rest of the page are left alone.
  const renderedNow = (el) => {
    for (const n of lineage(el)) {
      for (const running of n.getAnimations()) if (running instanceof CSSTransition) running.finish();
    }
    return rendered(el);
  };
  const stops = () => {
    const root = rootEl();
    // The root element itself counts, the body of a screen does not.
    return deepAll(SELECTOR).filter((el) => el !== document.body && contains(root, el) && interactiveNow(el));
  };
  // UI-WA-71: runs one synchronous blur or focus with the page's own focus listeners not reached: a capturing listener on
  // window stops the event at the start of its path and is removed at once. A capturing window listener that the page
  // registered before still runs; that is accepted, since nothing added later can get ahead of it.
  const unseen = (act) => {
    const types = ['blur', 'focusout', 'focus', 'focusin'];
    const stop = (e) => e.stopImmediatePropagation();
    // A focus move inside one shadow root never reaches window, so every open root gets the listeners too.
    const targets = [window].concat(deepAll('*').filter((el) => el.shadowRoot !== null).map((el) => el.shadowRoot));
    const listen = (method) => { for (const target of targets) for (const type of types) target[method](type, stop, true); };
    listen('addEventListener');
    try { act(); } finally { listen('removeEventListener'); }
  };
  // UI-WA-71, UI-WA-72: a temporary element that can hold the focus: out of the layout flow, no size and no paint, and
  // carrying `temp`, so no path counts it.
  const makeAside = () => {
    const t = document.createElement('span');
    t.setAttribute('tabindex', '-1');
    t.setAttribute(temp, '');
    const style = { display: 'block', position: 'fixed', width: '0', height: '0', margin: '0', padding: '0', border: '0', outline: '0', overflow: 'hidden', opacity: '0' };
    for (const [name, value] of Object.entries(style)) t.style.setProperty(name, value, 'important');
    return t;
  };
  // Puts the focus on `el`. A frame is focused through its window: after `iframe.focus()` the Chromium of the gate can keep naming
  // that `iframe` as the active element when Tab goes on into another frame, which would be read as a revisit.
  const giveFocus = (el, options) => ((el.localName === 'iframe' || el.localName === 'frame') && el.contentWindow !== null ? el.contentWindow.focus() : el.focus(options));
  const take = (el) => unseen(() => giveFocus(el, { preventScroll: true, focusVisible: true }));
  let aside = null;
  window.__uiA11y = {
    // UI-WA-60: the nearest visible aria-modal element that is the element root or wraps it, else the first visible one inside
    // it. role="dialog" alone is not looked at. True when the story is walked in dialog mode.
    modalStory() {
      const root = rootEl();
      const isModal = (el) => el.getAttribute('aria-modal') === 'true' && rendered(el);
      for (let n = root; n !== null && modal === null; n = parentOf(n)) if (isModal(n)) { modal = n; area = root; }
      if (modal === null) {
        modal = deepAll('[aria-modal="true"]').find((el) => contains(root, el) && isModal(el)) || null;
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
      const before = activeElement();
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
        const now = activeElement();
        // UI-WA-80: a host that delegates focus into its own shadow root passes nothing on.
        const delegated = delegates(el) && contains(el, now || el);
        if (got && now && now !== el && now !== document.body && now !== document.documentElement && !delegated) found.push(id);
      }
      if (before && before !== document.body) before.focus({ preventScroll: true });
      else if (activeElement()) activeElement().blur();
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
      if (activeElement() && activeElement() !== document.body) activeElement().blur();
    },
    interactive() {
      // UI-WA-61: in dialog mode only the judged area and what is inside it are candidates.
      // A radio group is that of one form, or of the document or shadow root that holds its buttons (UI-WA-77).
      const scopes = [];
      const groupOf = (el) => {
        const scope = el.form || el.getRootNode();
        if (!scopes.includes(scope)) scopes.push(scope);
        return `${scopes.indexOf(scope)}|${el.name}`;
      };
      return stops().filter((el) => area === null || contains(area, el)).map((el) => {
        const entry = {
          id: idOf(el),
          target: targetOf(el),
          // UI-WA-64: only tabindex="0" can make a focus guard.
          stop: el.getAttribute('tabindex') === '0',
          // A radio button counts as reached when any radio button of its group is (UI-WA-9).
          group: el.localName === 'input' && el.type === 'radio' && el.name !== '' ? groupOf(el) : null,
        };
        // UI-WA-80: the host never holds focus, so it is reached through an interactive element of its shadow root.
        const inner = delegates(el) ? deepAll(SELECTOR, el.shadowRoot).filter(interactiveNow) : [];
        return inner.length > 0 ? Object.assign(entry, { within: inner.map(idOf) }) : entry;
      });
    },
    snapshot() {
      const a = activeElement();
      // UI-WA-36: the dialog walk names where focus stands, `body` when nothing is focused.
      if (!a || a === document.body || a === document.documentElement) return dialog || modal !== null ? { kind: 'body', target: 'body' } : { kind: 'body' };
      const root = rootEl();
      // UI-WA-73: while Tab moves through the inner stops of such a control the active element stays the control itself.
      const native = a.matches('video[controls], audio[controls]') || (a.localName === 'input' && ['date', 'time', 'datetime-local', 'month', 'week'].includes(a.type));
      // UI-WA-81: while Tab moves through a frame the active element stays the `iframe`; the walk reads the inside itself.
      const frame = a.localName === 'iframe' || a.localName === 'frame';
      if (modal !== null) {
        // UI-WA-61, UI-WA-63: passing through the modal outside the judged area, or out of the modal (target from body).
        if (!contains(area, a)) return contains(modal, a) ? { kind: 'modal', id: idOf(a), native, frame } : { kind: 'outside', id: idOf(a), native, frame, target: targetOf(a, document.body) };
      } else if (!contains(root, a)) return dialog ? { kind: 'outside', target: targetOf(a) } : { kind: 'outside' };
      const r = a.getBoundingClientRect();
      return { kind: 'inside', id: idOf(a), native, frame, target: targetOf(a), box: { x: r.left, y: r.top, width: r.width, height: r.height } };
    },
    // UI-WA-81: handed to the browser driver, which alone can look into a frame of another origin.
    active() { return activeElement(); },
    // UI-WA-89: the box of the element holding focus, as in snapshot().
    box() { const r = activeElement().getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; },
    rootTarget() { const r = rootEl(); return r === null ? null : targetOf(r); },
    // UI-WA-85: the path of an element handed in by the browser driver.
    targetOfElement(el) { return targetOf(el); },
    // UI-WA-86: focus inside a frame goes to a temporary element of the dialog, which a dialog holding nothing but the frame
    // can take too: beside the `iframe` when that is in the dialog, else last in the dialog. True when it was moved.
    leaveFrame() {
      const a = activeElement();
      const root = rootEl();
      if (root === null || !a || (a.localName !== 'iframe' && a.localName !== 'frame')) return false;
      if (a !== root && contains(root, a)) this.placeAside(idOf(a));
      else { aside = makeAside(); root.appendChild(aside); }
      this.focusAside();
      return true;
    },
    // UI-WA-75: the dialog element is, lies inside or holds a native modal (`showModal()`), so a wrapping host and a named
    // content element count too.
    nativeModal() { const r = rootEl(); return r !== null && (lineage(r).some((n) => n.matches(':modal')) || deepAll(':modal').some((m) => contains(r, m))); },
    blur() { if (activeElement()) activeElement().blur(); },
    refocus(id) { giveFocus(known[id], { preventScroll: true }); },
    quietBlur() { unseen(() => { if (activeElement()) activeElement().blur(); }); },
    // focusVisible: the look of the element is that after Tab, whatever held the focus in between.
    quietRefocus(id) { take(known[id]); },
    // It goes last into the parent of the element (which may be a shadow root), so no rule between the element and its next
    // sibling changes.
    placeAside(id) {
      aside = makeAside();
      // Beside an element slotted by name, only the same slot renders it.
      if (known[id].hasAttribute('slot')) aside.setAttribute('slot', known[id].getAttribute('slot'));
      known[id].parentNode.appendChild(aside);
    },
    focusAside() { take(aside); },
    removeAside() { unseen(() => aside.remove()); aside = null; },
    // UI-WA-72: an element hidden because nothing around it holds focus any more (`:focus-within`) cannot be focused itself:
    // focus goes into an ancestor first, the nearest one that shows it again. When none does, the place where Tab goes on is
    // left just before the hidden part, so that the walk continues as if nothing had been tried.
    reopen(id) {
      const el = known[id];
      if (!el.isConnected) return;
      // Up through slots and shadow roots; a slot has no box of its own and its children are only a fallback.
      const above = (n) => n.assignedSlot || (n instanceof ShadowRoot ? n.host : n.parentNode);
      for (let n = above(el); n !== null && n !== document && n !== document.body; n = above(n)) {
        if (n.localName === 'slot') continue;
        const t = makeAside();
        n.appendChild(t);
        take(t);
        const shown = renderedNow(el);
        if (shown) take(el);
        unseen(() => t.remove());
        if (shown) return;
      }
      let closed = el;
      for (let up = parentOf(closed); up !== null && up !== document.body && !renderedNow(up); up = parentOf(closed)) closed = up;
      const t = makeAside();
      if (closed.hasAttribute('slot')) t.setAttribute('slot', closed.getAttribute('slot'));
      closed.parentNode.insertBefore(t, closed);
      take(t);
      unseen(() => t.remove());
    },
    stillRendered(id) { return known[id].isConnected && renderedNow(known[id]); },
  };
}

// UI-WA-102: a bounded wait that runs out without failing the state is noted, and such a state is never kept. `waits` is that of one
// state; the first cause stays.
const newWaits = () => ({ why: null });
const lapse = (waits, why) => { if (waits.why === null) waits.why = why; };

const nextFrame = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));

// UI-WA-81: runs in a frame: the innermost element holding focus there, through its open shadow roots.
const activeInFrame = () => {
  let a = document.activeElement;
  while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
  return a;
};

// UI-WA-89: runs in the document of the `iframe`: scrolls it into view when it is not, and says whether it did. It is in view when
// it lies within the window and nothing covers it, asked at its middle and near its four edges: that also sees a scroll container
// that clips it and a sticky header. One larger than the window is in view when it fills a quarter of it: Tab into its content has
// scrolled to what has the focus there, which another scroll would move away, under a sticky header for one. `once` leaves an
// element alone that was asked before. The scroll is instant, also where the page asks for a smooth one, so it is over when this
// returns; on such a page the scroll of Tab itself is waited for first.
const revealFrame = async (el, once) => {
  if (once) {
    if (window.__uiA11yRevealed === undefined) Object.defineProperty(window, '__uiA11yRevealed', { value: new WeakSet() });
    if (window.__uiA11yRevealed.has(el)) return false;
    window.__uiA11yRevealed.add(el);
  }
  const width = document.documentElement.clientWidth;
  const height = document.documentElement.clientHeight;
  let smooth = false;
  for (let n = el; n !== null && !smooth; n = n.parentElement || n.getRootNode().host || null) smooth = window.getComputedStyle(n).scrollBehavior === 'smooth';
  // Still once it has not moved for 10 frames; at most 120 frames.
  for (let frames = 0, still = 0, before = ''; smooth && still < 10 && frames < 120; frames++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    const now = el.getBoundingClientRect();
    const at = `${now.left} ${now.top}`;
    still = at === before ? still + 1 : 0;
    before = at;
  }
  // The scroll was still moving after the last frame that is waited for.
  if (smooth && still < 10) window.__uiA11yLapsed = true;
  const r = el.getBoundingClientRect();
  const fitsX = r.width <= width;
  const fitsY = r.height <= height;
  const within = (start, end, size, fits) => (fits ? start >= -1 && end <= size + 1 : Math.min(end, size) - Math.max(start, 0) >= size / 4);
  const uncovered = () => {
    // An element that takes no pointer is never the one found at a point.
    if (window.getComputedStyle(el).pointerEvents === 'none') return true;
    const left = Math.max(r.left, 0) + 2;
    const right = Math.min(r.right, width) - 2;
    const top = Math.max(r.top, 0) + 2;
    const bottom = Math.min(r.bottom, height) - 2;
    if (right < left || bottom < top) return true;
    const x = (left + right) / 2;
    const y = (top + bottom) / 2;
    const tree = el.getRootNode();
    return [[x, y], [x, top], [x, bottom], [left, y], [right, y]].every((p) => tree.elementFromPoint(p[0], p[1]) === el);
  };
  if (within(r.left, r.right, width, fitsX) && within(r.top, r.bottom, height, fitsY) && uncovered()) return false;
  el.scrollIntoView({ behavior: 'instant', block: fitsY ? 'center' : 'start', inline: 'nearest' });
  return true;
};

// Runs in the frame of the element. The key stays the same between presses and differs between documents, so an element of a
// frame that has navigated is a new one.
const identifyInFrame = (el) => {
  if (window.__uiA11yFrame === undefined) {
    Object.defineProperty(window, '__uiA11yFrame', { value: { doc: `${performance.timeOrigin}-${Math.random()}`, ids: new WeakMap(), n: 0 } });
  }
  const s = window.__uiA11yFrame;
  if (!s.ids.has(el)) s.ids.set(el, ++s.n);
  // UI-WA-87: a frame that holds focus with no element of it focused names its body, which is no stop unless it is edited.
  const stop = (el !== document.body && el !== document.documentElement) || el.isContentEditable;
  return { key: `${s.doc}:${s.ids.get(el)}`, stop, native: el.matches('video[controls], audio[controls]') || (el.localName === 'input' && ['date', 'time', 'datetime-local', 'month', 'week'].includes(el.type)) };
};

// UI-WA-77, UI-WA-81: runs in the document that holds `iframe`: whether `active` is the host of a closed shadow root in which
// the `iframe` is. Such a host stays one element, also while the focus is in that frame.
const hiddenBehind = (iframe, active) => {
  let host = null;
  for (let root = iframe.getRootNode(); root !== iframe.ownerDocument; root = root.host.getRootNode()) if (root.mode === 'closed') host = root.host;
  return host !== null && host === active;
};

// UI-WA-81: whether the documents agree on where the focus is. `keyboard.press` resolves when the process that had the focus has
// handled the key; a frame in another process takes or gives up the focus later, and until then a read of the page or of the
// frame is not that of a finished press. A frame element is active exactly when the document of its frame has the focus, at every
// level. A frame that does not say within `answerMs` cannot say: it counts as agreeing, is kept in `unanswering` and is not
// asked again. `holders` gets every frame seen to have the focus, one behind a closed shadow root included. Rejects for a frame
// that is removed or navigating.
async function focusAgrees(page, silent, unanswering, answerMs, holders) {
  // null when the frame cannot say.
  const hasFocus = async (frame) => {
    if (unanswering.has(frame) || (silent.has(frame) && frame.url() === '')) return null;
    try {
      const answer = await raceDeadline(underOwnLimit(() => frame.evaluate(() => document.hasFocus())), Date.now() + answerMs);
      if (answer !== EXPIRED) return answer;
      unanswering.add(frame);
    } catch (_) { /* gone or navigating */ }
    return null;
  };
  let frame = page.mainFrame();
  let active = await page.evaluateHandle(() => window.__uiA11y.active());
  for (;;) {
    const element = active.asElement();
    const inner = element === null ? null : await element.contentFrame();
    if (inner === null) {
      const claims = await Promise.all(frame.childFrames().map(async (child) => {
        if ((await hasFocus(child)) !== true) return false;
        if (!(await (await child.frameElement()).evaluate(hiddenBehind, active))) return true;
        holders.add(child);
        return false;
      }));
      return !claims.includes(true);
    }
    const focused = await hasFocus(inner);
    if (focused !== true) return focused === null;
    holders.add(inner);
    frame = inner;
    active = await frame.evaluateHandle(activeInFrame);
  }
}

// UI-WA-81: waits, a frame of the page at a time, until the focus has arrived where the last press sent it; true when it did not
// within `timeoutMs`. One frame may take half of that to answer, so a silent one does not use up the wait. A frame that is
// removed or navigating is asked again. A frame whose script holds Tab agrees at once, so a trap is neither delayed nor hidden.
// A read of no element (`none`) is the one that ends a walk, and the documents agree also while the focus is on its way and none
// has it: so it has to hold twice, a frame apart. Known limit: no sign that does not depend on time tells that apart from focus
// that left the page. A hand-over that takes longer than that frame is read as `body`, which is what a walk without the wait
// reads: it can repeat that finding and add no other.
async function awaitFocus(page, silent, unanswering, none, timeoutMs, holders = new Set()) {
  const deadline = Date.now() + timeoutMs;
  const needed = none ? 2 : 1;
  for (let held = 0; ;) {
    let agrees = false;
    try {
      agrees = await raceDeadline(underOwnLimit(() => focusAgrees(page, silent, unanswering, timeoutMs / 2, holders)), deadline);
    } catch (_) { /* a frame is removed or navigating */ }
    held = agrees === true ? held + 1 : 0;
    if (held >= needed) return false;
    if (agrees === EXPIRED || Date.now() >= deadline) return true;
    await nextFrame(page);
  }
}

// UI-WA-83: whether the `sandbox` attribute of the `iframe` of `frame` takes scripts away.
async function sandboxedOff(frame) {
  const sandbox = await (await frame.frameElement()).getAttribute('sandbox');
  return sandbox !== null && !sandbox.toLowerCase().split(/\s+/).includes('allow-scripts');
}

// UI-WA-83: runs in a frame: whether the media feature says that scripts are off there (a sandbox of the response, say). Both
// values are read, so a page that replaced `matchMedia` with one that matches everything, or nothing, is not taken for one.
const scriptingOff = () => {
  const scripting = (value) => typeof matchMedia === 'function' && matchMedia(`(scripting: ${value})`)?.matches === true;
  return scripting('none') && !scripting('enabled');
};

// Whether no animation frame callback runs in `frame`: no script runs there, by its own sandbox, by that of a frame above it
// (a sandbox is inherited) or by one of the response.
async function givesNoFrame(frame) {
  for (let f = frame; f.parentFrame() !== null; f = f.parentFrame()) if (await sandboxedOff(f)) return true;
  return frame.evaluate(scriptingOff);
}

// UI-WA-10: waits until each of `frames` has drawn what it was last told to. A frame of another process draws, and drops, its
// focus look later than the call that moved the focus returns, and a capture of the page does not wait for it. The second
// animation frame begins after the first one has been drawn. `draws` is that of one walk: the frames that have drawn in it, and
// whether a wait ran into `timeoutMs`. After that only a frame that has drawn is waited for, so frames that never give an
// animation frame cost the bound once. A frame that is gone or navigating has nothing to wait for.
// Known limit: a frame without this sign (givesNoFrame, or one first met after a wait ran out) is judged by what the captures
// show without a wait for it, so one that is then late to draw or drop its look can give a false KEYBOARD-FOCUS-NOT-VISIBLE.
async function awaitDraw(frames, draws, timeoutMs) {
  await Promise.all([...frames].map(async (frame) => {
    if (draws.expired && !draws.drawn.has(frame)) return;
    const draw = async () => {
      if (await givesNoFrame(frame)) return false;
      await frame.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      return true;
    };
    try {
      const drawn = await raceDeadline(underOwnLimit(draw), Date.now() + timeoutMs);
      if (drawn === EXPIRED) {
        draws.expired = true;
        draws.drawn.delete(frame);
      } else if (drawn) draws.drawn.add(frame);
    } catch (_) { /* gone or navigating */ }
  }));
}

// UI-WA-81, UI-WA-82: the element active inside the frame that holds the focus of the page, nested frames and frames of another
// origin included, as {key, stop, native, handle}; null when it cannot be read: the frame is gone or navigating, does not answer, or
// the page offers no element handles. Never rejects.
// UI-WA-89: a nested `iframe` on the way is scrolled into view once, and `onReveal` is called when that scrolled.
async function readFrame(page, onReveal, silent, waits = newWaits()) {
  if (typeof page.evaluateHandle !== 'function') return null;
  const read = async () => {
    let handle = await page.evaluateHandle(() => window.__uiA11y.active());
    for (;;) {
      const frame = await handle.asElement().contentFrame();
      // A lazy frame that did not load has had its wait already.
      if (silent.has(frame) && frame.url() === '') return null;
      handle = await frame.evaluateHandle(activeInFrame);
      if (!(await handle.evaluate((el) => el.localName === 'iframe' || el.localName === 'frame'))) break;
      if (await handle.evaluate(revealFrame, true)) await onReveal();
    }
    return Object.assign(await handle.evaluate(identifyInFrame), { handle });
  };
  try {
    const found = await raceDeadline(underOwnLimit(read), Date.now() + FRAME_READ_TIMEOUT_MS);
    if (found === EXPIRED) lapse(waits, 'a frame did not say what has its focus in time');
    return found === EXPIRED ? null : found;
  } catch (_) {
    return null;
  }
}

// Judging the look of the `iframe` blurs it, and `iframe.focus()` leaves its frame with no element focused: in the Chromium of
// the gate a nested frame then starts again at its first element, which would be read as a revisit. So the focus goes back to
// the element of the frame that had it. A frame that is gone by now is left as it is: the next press reads it.
async function focusInFrame(inner, waits) {
  try {
    const done = await raceDeadline(underOwnLimit(() => inner.handle.evaluate((el) => el.focus({ preventScroll: true, focusVisible: true }))), Date.now() + FRAME_READ_TIMEOUT_MS);
    if (done === EXPIRED) lapse(waits, 'a frame did not take the focus back in time');
  } catch (_) { /* navigated or removed */ }
}

// UI-WA-9..11: presses Tab from the document start and judges each element focus lands on. Returns the targets of
// the interactive elements never reached, of the elements reached without a visible focus, and of the trap.
// A screen without a dialog starts where its steps left the focus, then goes on from the document start (UI-WA-69, UI-WA-70).
// `dialog` (UI-WA-35, UI-WA-36): `rootMark` tags a dialog element; the walk starts from the element focused now, ends when
// Tab lands on an element already visited, and names focus that stands outside the dialog (`focusEscaped`). `isScreen`
// asks for `empty` (UI-WA-37), which a story never gets. A walk that is neither is a story's: its focus guards are no
// finding (UI-WA-64), and with a modal element it runs in dialog mode (UI-WA-60..63). `emulatesFocus` (UI-WA-57): the story
// paints its focus look without real focus, so the captures of UI-WA-10 can be equal where nothing is wrong and are not compared.
async function walk(p, page, viewport, rootMark, { dialog = false, isScreen = false, emulatesFocus = false, silent = new Set(), focusTimeoutMs = FRAME_READ_TIMEOUT_MS, waits = newWaits() } = {}) {
  await page.evaluate(installAgent, { mark: rootMark, temp: `data-${p.name}-temp`, dialog });
  // The element focused when a walk starts in place: visited, but judged only when Tab lands on it, since script focus or a
  // pointer click may legitimately show no ring.
  let startId = null;
  let startFrame = null;
  // UI-WA-69: a screen state keeps the focus its steps left, so that a control that closes on lost focus is still open.
  if (isScreen && !dialog) {
    const focused = await page.evaluate(() => window.__uiA11y.snapshot());
    if (focused.kind === 'inside') startId = focused.id;
    // UI-WA-82: the element of a frame the walk starts on is one it has been on.
    if (startId !== null && focused.frame === true) startFrame = focused;
  }
  const startedInPlace = !dialog && startId !== null;
  // A dialog is walked from where the steps left focus: opening a dialog moves focus into it.
  if (!dialog && startId === null) await page.evaluate(() => window.__uiA11y.reset());
  const story = !dialog && !isScreen && rootMark !== null;
  const modal = story && await page.evaluate(() => window.__uiA11y.modalStory());
  const interactive = await page.evaluate(() => window.__uiA11y.interactive());
  const visited = new Set(startId === null ? [] : [startId]);
  // UI-WA-69: what the first leg of a screen walk visited, set once the second leg runs from the document start.
  let firstLeg = null;
  let startJudged = false;
  const notVisible = [];
  let presses = 0;
  let released = false;
  let trap = null;
  let focusEscaped = null;
  // UI-WA-64: every element a Tab press was seen to hold focus on, wherever it is; never cleared.
  const held = new Set();
  // UI-WA-73: the element the last press left the focus on, and how many presses in a row have stayed there.
  let at = startId;
  let stays = 0;
  // UI-WA-81: the elements of frames the walk has been on, the one the focus is on, and the presses in a row on that one;
  // UI-WA-82: the presses in a row that stayed on a frame which could not be read.
  const inFrames = new Set();
  let innerAt = null;
  let innerStays = 0;
  let unread = 0;
  // UI-WA-87: whether a Tab press landed on an element inside a frame.
  let landedInFrame = false;
  // UI-WA-89: whether the walk has scrolled to an `iframe`, so that boxes are read again and looks compared again.
  let scrolled = false;
  // UI-WA-81: the frames that did not say whether they have the focus, and whether a wait for the focus ran into its bound: after
  // that the walk waits no more, so a page on which the documents never agree costs the bound once.
  const unanswering = new Set();
  let waitExpired = false;
  // UI-WA-10: what the waits of this walk for a frame to draw have found.
  const draws = { drawn: new Set(), expired: false };

  const onReveal = async () => {
    scrolled = true;
    await nextFrame(page);
  };
  // UI-WA-89: scrolls the `iframe` that holds the focus into view when it is not. Never rejects for a frame that is gone or a
  // page that offers no element handles, as readFrame does not.
  const reveal = async () => {
    if (typeof page.evaluateHandle !== 'function') return;
    try {
      const element = await page.evaluateHandle(() => window.__uiA11y.active());
      if (await element.evaluate(revealFrame, false)) await onReveal();
    } catch (_) { /* the frame is gone */ }
  };
  // UI-WA-81: reads the frame `snap` stands on; true when the press that stayed on its `iframe` moved inside it.
  const movedInFrame = async (snap, stayed) => {
    // Only on landing: while Tab moves through the frame the browser itself scrolls to what has the focus.
    if (!stayed) await reveal();
    const inner = await readFrame(page, onReveal, silent, waits);
    // The box for the focus look is that after any scroll, also one a nested frame caused.
    if (scrolled && snap.box !== undefined) snap.box = await page.evaluate(() => window.__uiA11y.box());
    if (inner === null) {
      innerAt = null;
      unread = stayed ? unread + 1 : 0;
      if (unread > MAX_INNER_PRESSES) lapse(waits, 'a frame stayed unreadable');
      return stayed && unread <= MAX_INNER_PRESSES;
    }
    snap.inner = inner;
    unread = 0;
    innerStays = stayed && inner.key === innerAt ? innerStays + 1 : 0;
    innerAt = inner.key;
    const fresh = !inFrames.has(inner.key);
    inFrames.add(inner.key);
    // A native control of a frame is one as on the page (UI-WA-73).
    return stayed && (fresh || (inner.native && innerStays > 0 && innerStays <= MAX_INNER_PRESSES));
  };

  const tab = async () => {
    // Asked before the press too: a frame that the press removes may have had the focus on its way.
    const frames = () => typeof page.frames === 'function' && page.frames().length > 1;
    const framed = frames();
    await page.keyboard.press('Tab');
    await nextFrame(page);
    presses++;
    const read = () => page.evaluate(() => window.__uiA11y.snapshot());
    let snap = await read();
    // UI-WA-81: a press that moved to another element of this document has landed. A read of a frame element, of nothing or of
    // the element of the press before may be one of a focus that is on its way between two processes. The read that is judged is
    // one taken after the documents agree: the focus may have arrived between the first read and that check.
    const unsure = snap.frame === true || snap.id === undefined || snap.id === at;
    if (unsure && !waitExpired && (framed || frames())) {
      waitExpired = await awaitFocus(page, silent, unanswering, snap.id === undefined, focusTimeoutMs);
      if (waitExpired) lapse(waits, 'the focus did not arrive in time');
      snap = await read();
    }
    if (snap.id !== undefined) held.add(snap.id);
    const stayed = snap.id !== undefined && snap.id === at;
    stays = stayed ? stays + 1 : 0;
    at = snap.id;
    // A move inside a native control (UI-WA-73, UI-WA-74) or inside a frame (UI-WA-81): counted as a press, looked at by no walk.
    snap.movedInside = snap.native === true && stays > 0 && stays <= MAX_INNER_PRESSES;
    if (snap.frame === true) snap.movedInside = await movedInFrame(snap, stayed);
    if (snap.kind === 'inside' && snap.inner !== undefined && snap.inner.stop) landedInFrame = true;
    return snap;
  };
  const stillRendered = (id) => page.evaluate((i) => window.__uiA11y.stillRendered(i), id);
  // UI-WA-10: a focus that has just moved, on a page with frames, is waited for as after a press (UI-WA-81). `holders` collects
  // the frames that had it, so that their picture is waited for too, after they lost it as well (awaitDraw).
  const handOver = async (holders = new Set()) => {
    if (waitExpired || typeof page.frames !== 'function' || page.frames().length < 2) return;
    waitExpired = await awaitFocus(page, silent, unanswering, false, focusTimeoutMs, holders);
    if (waitExpired) lapse(waits, 'the focus did not arrive in time');
  };
  const handedOverAndDrawn = async (holders) => {
    await handOver(holders);
    if (holders.size === 0) return;
    await awaitDraw(holders, draws, focusTimeoutMs);
    // The page composes what the frame has drawn.
    await nextFrame(page);
  };
  // The ways of taking the focus off a judged element, each with its way back (UI-WA-71). `seen` is the one of UI-WA-10.
  const quietRefocus = (id) => page.evaluate((i) => window.__uiA11y.quietRefocus(i), id);
  const seen = {
    away: () => page.evaluate(() => window.__uiA11y.blur()),
    back: (id) => page.evaluate((i) => window.__uiA11y.refocus(i), id),
  };
  const unseenBlur = { away: () => page.evaluate(() => window.__uiA11y.quietBlur()), back: quietRefocus };
  const unseenAside = {
    before: (id) => page.evaluate((i) => window.__uiA11y.placeAside(i), id),
    away: () => page.evaluate(() => window.__uiA11y.focusAside()),
    back: quietRefocus,
    after: () => page.evaluate(() => window.__uiA11y.removeAside()),
  };
  // UI-WA-10: the box extended by 8 px, captured focused and again without focus; equal pixels mean no visible focus.
  const judgeFocus = async (snap) => {
    if (emulatesFocus) return;
    const b = snap.box;
    const x = Math.max(0, Math.floor(b.x - FOCUS_MARGIN));
    const y = Math.max(0, Math.floor(b.y - FOCUS_MARGIN));
    const x2 = Math.min(viewport.width, Math.ceil(b.x + b.width + FOCUS_MARGIN));
    const y2 = Math.min(viewport.height, Math.ceil(b.y + b.height + FOCUS_MARGIN));
    if (x2 <= x || y2 <= y) { notVisible.push(snap.target); return; }
    const holders = new Set();
    // Each capture is that of a finished hand-over.
    const shot = async () => {
      await handedOverAndDrawn(holders);
      return page.screenshot({ clip: { x, y, width: x2 - x, height: y2 - y }, animations: 'disabled', caret: 'hide', type: 'png' });
    };
    // UI-WA-71, UI-WA-72: in the first leg of a walk started in place the page first does not see focus leave, so that a
    // component that closes then stays open. Pixels of an element that is gone say nothing about a focus look.
    const inPlace = startedInPlace && firstLeg === null;
    for (const way of inPlace ? [unseenAside, unseenBlur, seen] : [seen]) {
      let visible = false;
      // UI-WA-89: a frame whose content changes between the two captures changes the pixels by itself. So the look of an `iframe`
      // counts only when the element, focused again, looks as it did before; else it is compared again, at most
      // MAX_LOOK_RETRIES times. A frame that never stops changing then counts as having a look.
      for (let retry = 0; ; retry++) {
        if (way.before) await way.before(snap.id);
        let focused;
        try {
          focused = await shot();
          await way.away();
          visible = !png.same(focused, await shot()) && (!inPlace || await stillRendered(snap.id));
        } finally {
          await way.back(snap.id);
          if (way.after) await way.after();
          // Before the element of the frame is focused again, and so also before the next press.
          await handOver(holders);
          if (snap.inner !== undefined) await focusInFrame(snap.inner, waits);
        }
        if (visible && scrolled && snap.frame === true && retry === MAX_LOOK_RETRIES) lapse(waits, 'a frame kept changing its focus look');
        if (!visible || !scrolled || snap.frame !== true || retry === MAX_LOOK_RETRIES || png.same(focused, await shot())) break;
      }
      if (visible) return;
      if (inPlace && !(await stillRendered(snap.id))) {
        await page.evaluate((i) => window.__uiA11y.reopen(i), snap.id);
        await handOver(holders);
        if (snap.inner !== undefined) await focusInFrame(snap.inner, waits);
        // Closed for good: no further comparison has an element to look at.
        if (!(await stillRendered(snap.id))) break;
      }
    }
    notVisible.push(snap.target);
  };
  // UI-WA-11: one Escape and one Tab before a trap is reported.
  const release = async () => {
    released = true;
    // At the cap there is no Tab left to see where Escape led: cut off, as inside a control.
    if (presses >= MAX_TABS) return { movedInside: true };
    await page.keyboard.press('Escape');
    let snap = await tab();
    while (snap.movedInside && presses < MAX_TABS) snap = await tab();
    return snap;
  };

  // UI-WA-61: the presses that only bring focus to the judged area of a modal story: where they stood, to see them loop, and
  // whether one Escape was already spent to get past a control that holds Tab.
  const sought = new Set();
  let entered = false;
  let seekReleased = false;
  // UI-WA-63: where focus left the modal of a story past a guard. Apart from `focusEscaped`, which is a screen's.
  let leak = null;

  const heldNever = (id) => !held.has(id);
  const guardsAmong = async (ids) => {
    if (ids.length === 0) return [];
    const found = await page.evaluate((list) => window.__uiA11y.guards(list), ids);
    // The focus is put back where it was, and a press may follow.
    await handOver();
    return found;
  };
  // The elements of `interactive` that Tab has not reached; a focus guard of a story is none (UI-WA-64).
  const unreached = async () => {
    const reached = new Set(interactive.filter((e) => e.group !== null && visited.has(e.id)).map((e) => e.group));
    // UI-WA-80: `within` are the elements a delegating host passes the focus to.
    const landed = (e) => visited.has(e.id) || (e.within || []).some((id) => visited.has(id));
    const rest = interactive.filter((e) => !landed(e) && !(e.group !== null && reached.has(e.group)));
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
  // UI-WA-75: the presses in a row that have left the focus on `body` in a dialog walk.
  let onBody = 0;
  if (dialog) {
    const start = await page.evaluate(() => window.__uiA11y.snapshot());
    if (start.kind === 'inside') { startId = at = start.id; visited.add(start.id); } else focusEscaped = start.target;
    if (start.kind === 'inside' && start.frame === true) startFrame = start;
  }
  if (startFrame !== null) await movedInFrame(startFrame, false);
  while (focusEscaped === null) {
    if (presses >= MAX_TABS) {
      // UI-WA-11: 200 presses that all landed on new elements are a walk cut off, not a trap.
      capped = true;
      break;
    }
    let snap = await tab();
    if (snap.movedInside) continue;
    if (dialog) {
      // UI-WA-75: a native modal keeps the page inert, so `body` after its last control is the browser's own interface and Tab
      // comes back. Asked on each such press: a dialog that closed meanwhile is modal no more.
      if (snap.kind === 'body' && onBody < MAX_BODY_PRESSES && await page.evaluate(() => window.__uiA11y.nativeModal())) { onBody++; continue; }
      onBody = 0;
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
        // Cut off inside a control or a frame: the walk is not over and nothing is known of a trap.
        if (snap.movedInside) { capped = true; break; }
        if ((snap.kind !== 'inside' && snap.kind !== 'modal') || visited.has(snap.id)) break;
      }
      visited.add(snap.id);
      if (snap.kind === 'inside') await judgeFocus(snap);
      continue;
    }
    // UI-WA-69: the second leg ends on an element of the first, which is expected; a revisit of anything else is a trap.
    const metFirstLeg = () => firstLeg !== null && firstLeg.has(snap.id);
    let left = snap.kind !== 'inside';
    if (!left && !metFirstLeg() && visited.has(snap.id)) {
      if (released) trap = snap.target;
      else {
        snap = await release();
        if (snap.movedInside) { capped = true; break; }
        left = snap.kind !== 'inside';
        if (!left && !metFirstLeg() && visited.has(snap.id)) trap = snap.target;
      }
    }
    // UI-WA-70: the start element is judged when Tab lands on it, also where that ends the walk.
    if (!left && snap.id === startId && !startJudged && interactive.some((e) => e.id === startId)) {
      startJudged = true;
      await judgeFocus(snap);
    }
    if (trap !== null) break;
    if (left) {
      if (startId === null || firstLeg !== null) break;
      // The first leg left the page: go on from the document start, with a release of its own for a trap there.
      firstLeg = new Set(visited);
      released = false;
      await page.evaluate(() => window.__uiA11y.reset());
      await handOver();
      continue;
    }
    if (metFirstLeg()) break;
    visited.add(snap.id);
    await judgeFocus(snap);
  }

  // UI-WA-10, UI-WA-11: a walk cut off at its cap did not walk the elements after it, so none is reported unreachable.
  // A walk that focus left (UI-WA-36) did not walk the rest of the dialog, so none of it is reported unreachable.
  let missed = capped || focusEscaped !== null || leak !== null ? [] : await unreached();
  // UI-WA-70: what a walk started in place closed itself is not reported; Shift+Tab may reach it.
  if (startedInPlace) {
    const shown = [];
    for (const e of missed) if (await stillRendered(e.id)) shown.push(e);
    missed = shown;
  }
  const unreachable = missed.map((e) => e.target);
  // UI-WA-37: no element reached by Tab and none to reach in the root. The element a walk started on does not count.
  // UI-WA-87: an element of a frame that Tab landed on counts too, also inside the `iframe` the walk started on.
  const empty = isScreen && interactive.length === 0 && !landedInFrame && [...visited].every((id) => id === startId);
  if (unanswering.size > 0) lapse(waits, 'a frame did not say in time whether it has the focus');
  if (draws.expired) lapse(waits, 'a frame did not draw its focus look in time');
  if (typeof page.frames === 'function') {
    for (const frame of page.frames()) {
      try {
        const lapsed = await raceDeadline(underOwnLimit(() => frame.evaluate(() => window.__uiA11yLapsed === true)), Date.now() + FRAME_READ_TIMEOUT_MS);
        if (lapsed === true) lapse(waits, 'a smooth scroll did not come to rest in time');
        else if (lapsed === EXPIRED) lapse(waits, 'a frame did not answer in time');
      } catch (_) { /* the frame is gone */ }
    }
  }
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

// The findings of a raw result of axe: of a scan of this run or of a kept one.
function violationsOf(raw) {
  const violations = [];
  for (const v of raw.violations) for (const node of v.nodes) violations.push({ rule: v.id, target: targetText(node.target) });
  return violations;
}

// The value of what `ask` asks the frame, or an error once `ms` have passed: a bound of its own (UI-WA-83), so no limit of a call.
async function answerWithin(ask, ms) {
  const value = await raceDeadline(underOwnLimit(ask), Date.now() + ms);
  if (value === EXPIRED) throw new SilentFrameError(`a frame did not answer within ${ms} ms`);
  return value;
}

// UI-WA-83: rejects in a frame in which no script runs. A sandbox without `allow-scripts` says so itself, and a document whose scripts are off
// (a sandbox of the response) matches the media feature `scripting: none`; any other frame is asked to run a timer, which never fires where
// scripts do not run (the browser driver can still evaluate there) or where the thread is busy.
async function requireScripts(frame) {
  if (await sandboxedOff(frame)) throw new AxeError('no script runs in a sandboxed frame');
  if (await frame.evaluate(scriptingOff)) throw new AxeError('no script runs in the frame');
  await frame.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

// UI-WA-83, UI-WA-84: AxeBuilder waits for ever on a frame that runs no script or stops answering. It leaves out the content
// of a frame whose injection or partial run fails (a null partial result of axe), and axe then judges the rest of the page,
// the `iframe` element included; this builder makes such a frame fail, in bounded time, and keeps it in `leftOut`.
// AxeBuilder takes the frames one after the other, so every child frame of the page, nested ones included, is asked at once when the
// builder is made: silent frames cost their bound together, not each. The answer is kept for this scan; a frame that navigates is asked
// anew, as is one attached since or one whose question failed in any other way. `done()` ends the listening.
function frameBoundBuilder(AxeBuilder, page, leftOut, probeTimeoutMs, silent) {
  const failing = async (frame, work) => {
    try { return await work; } catch (e) { leftOut.add(frame); throw e; }
  };
  // Null for success, else the error: a question that no one comes to read is never an unhandled rejection.
  const outcome = (work) => work.then(() => null, (e) => e);
  const probe = (frame) => answerWithin(() => requireScripts(frame), probeTimeoutMs);
  const children = () => page.frames().filter((frame) => frame !== page.mainFrame());
  const unloaded = () => Promise.resolve(new SilentFrameError('a lazy frame did not load'));
  const probed = new Map(children().map((frame) => [frame, silent.has(frame) ? unloaded() : outcome(probe(frame))]));
  // A frame can answer and still not take the axe source in. Once one has not, the frames are not waited for one by one here either:
  // all of them are asked and given the source at once, and the outcome is kept here.
  let prepared = null;
  const navigated = (frame) => { probed.delete(frame); if (prepared !== null) prepared.delete(frame); };
  page.on('framenavigated', navigated);

  class FrameBoundBuilder extends AxeBuilder {
    // Not `super.inject`: it gives a frame 1 s of its own to take the source in and leaves out a frame that is only slow.
    async takeSource(frame) {
      await answerWithin(() => frame.evaluate(this.script()), probeTimeoutMs);
      await answerWithin(() => this.axeConfigure().then((configure) => frame.evaluate(configure)), probeTimeoutMs);
    }

    async prepare(frame) {
      if (prepared !== null && prepared.has(frame)) {
        const failure = await prepared.get(frame);
        if (failure === null) return;
        if (failure instanceof SilentFrameError) throw failure;
      }
      const answer = await probed.get(frame);
      if (answer instanceof SilentFrameError) throw answer;
      if (answer !== null) await probe(frame);
      try {
        await this.takeSource(frame);
      } catch (e) {
        if (e instanceof SilentFrameError && prepared === null) {
          prepared = new Map(children().filter((other) => other !== frame).map((other) => [other, outcome(probe(other).then(() => this.takeSource(other)))]));
        }
        throw e;
      }
    }

    // A frame that fails here fails whatever `shouldThrow` says.
    async inject(frames) {
      for (const frame of frames) await failing(frame, this.prepare(frame));
    }

    // A child frame is handed on as its two calls, each bounded.
    async runPartialRecursive(frame, context) {
      if (frame === page.mainFrame() || frame.bounded === true) return super.runPartialRecursive(frame, context);
      const call = (method) => (...args) => failing(frame, answerWithin(() => frame[method](...args), FRAME_SCAN_TIMEOUT_MS));
      return super.runPartialRecursive({ bounded: true, evaluate: call('evaluate'), evaluateHandle: call('evaluateHandle') }, context);
    }
  }
  return { builder: new FrameBoundBuilder({ page }), done: () => page.off('framenavigated', navigated) };
}

// UI-WA-85: the frames left out, each as the path of the `iframe` of the page that is or holds it. A frame that is gone by now
// has no element to name.
async function frameTargets(p, page, rootMark, frames) {
  if (frames.size === 0) return [];
  await page.evaluate(installAgent, { mark: rootMark, temp: `data-${p.name}-temp`, dialog: false });
  const targets = [];
  for (let frame of frames) {
    try {
      while (frame.parentFrame() !== null && frame.parentFrame() !== page.mainFrame()) frame = frame.parentFrame();
      const element = await answerWithin(() => frame.frameElement(), FRAME_READ_TIMEOUT_MS);
      targets.push(await page.evaluate((el) => window.__uiA11y.targetOfElement(el), element));
    } catch (_) { /* the frame is detached */ }
  }
  return targets;
}

// Runs in the parent document of a lazy `iframe` not loaded yet: its load starts at once, wherever it is, with no scroll and no
// focus (HTML, lazy loading attributes), and this resolves with its load event.
const loadEager = (el) => new Promise((resolve) => {
  el.addEventListener('load', () => resolve(), { once: true });
  el.setAttribute('loading', 'eager');
});

// UI-WA-89: loads every `iframe` with `loading="lazy"` that has not loaded, those in shadow roots and in frames included, the
// ones inside a frame once it has loaded, all within one bound; then puts the attribute back as the page had it, which
// unloads nothing. Each is set once, so a page that renders the attribute again makes no loop. A page without such a frame is
// not touched. Returns {any: one was set, silent: the frames that did not load within the bound}; these have had their wait, so
// neither the scan nor the walk waits for them again while they stay unloaded.
async function loadLazyFrames(page, waits = newWaits()) {
  if (typeof page.mainFrame !== 'function') return { any: false, silent: new Set() };
  const set = [];
  const visit = (frame) => Promise.all(frame.childFrames().map(async (child) => {
    try {
      // The address of a frame is empty until a document has come.
      if (child.url() === '') {
        const element = await child.frameElement();
        const was = await element.getAttribute('loading');
        if (was === null || was.toLowerCase() !== 'lazy') return;
        set.push({ child, element, was });
        await element.evaluate(loadEager);
      }
      await visit(child);
    } catch (_) { /* the frame is gone */ }
  }));
  const visited = await raceDeadline(underOwnLimit(() => visit(page.mainFrame())), Date.now() + FRAME_READ_TIMEOUT_MS);
  const silent = new Set(set.map((s) => s.child).filter((child) => child.url() === ''));
  if (visited === EXPIRED || silent.size > 0) lapse(waits, 'a lazy frame did not load in time');
  for (const { element, was } of set) {
    try { await element.evaluate((el, value) => el.setAttribute('loading', value), was); } catch (_) { /* the frame is gone */ }
  }
  return { any: set.length > 0, silent };
}

// Waits for the page after a step.
async function settleStep(pg, waits = newWaits()) {
  try { await pg.waitForLoadState('load', { timeout: STEP_TIMEOUT_MS }); } catch (e) {
    if (e.name === 'TimeoutError') lapse(waits, 'the page did not finish loading in time');
    /* else: the page did not navigate */
  }
  if (await browserLib.settle(pg)) lapse(waits, 'an image did not load in time');
  await nextFrame(pg);
}

// UI-WA-89: waits for the page once its lazy frames have loaded: settled as after a step, then quiet, both within one bound. The
// state has passed its own wait already, so expiry is no finding and the page is checked as it is: settle waits for every image,
// and a lazy one that is out of view never loads.
async function settleLoaded(page, waits = newWaits()) {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  if ((await raceDeadline(underOwnLimit(() => settleStep(page, waits)), deadline)) === EXPIRED || !(await browserLib.waitQuiet(page, SETTLE_QUIET_MS, deadline, { retryErrors: true }))) {
    lapse(waits, 'the page did not come to rest in time');
  }
}

// Runs axe and the keyboard walk on the page. `rootMark` is the attribute that tags the root element
// of a story; null stands for the whole document of a screen. `screen` is null for a story and, for a screen state,
// {dialogMark, dialogMissing}: the attribute that tags the dialog element (null without a `dialog`) and whether the
// selector found none (UI-WA-33), in which case axe still runs and the walk does not. `story` holds the options of a story.
async function checkOpenPage(p, page, viewport, rootMark, screen = null, story = {}, probeTimeoutMs = FRAME_PROBE_TIMEOUT_MS, focusTimeoutMs = FRAME_READ_TIMEOUT_MS, waits = newWaits()) {
  const lazy = await loadLazyFrames(page, waits);
  if (lazy.any) await settleLoaded(page, waits);
  const AxeBuilder = loadAxeBuilder();
  const leftOut = new Set();
  const bound = frameBoundBuilder(AxeBuilder, page, leftOut, probeTimeoutMs, lazy.silent);
  let builder = bound.builder.withTags(TAGS);
  if (rootMark !== null) builder = builder.include(`[${rootMark}]`);
  let raw;
  try {
    raw = await builder.analyze();
  } finally {
    bound.done();
  }
  const violations = violationsOf(raw);
  const framesNotScanned = await frameTargets(p, page, rootMark, leftOut);
  if (screen !== null && screen.dialogMissing) {
    return { violations, raw, framesNotScanned, keyboard: { unreachable: [], notVisible: [], trap: null, cutOff: null, focusEscaped: null, escapeNotClosed: null, empty: false, dialogMissing: true } };
  }
  const dialog = screen !== null && screen.dialogMark !== null;
  const keyboard = await walk(p, page, viewport, dialog ? screen.dialogMark : rootMark, { dialog, isScreen: screen !== null, emulatesFocus: story.emulatesFocus === true, silent: lazy.silent, focusTimeoutMs, waits });
  keyboard.escapeNotClosed = null;
  return { violations, raw, framesNotScanned, keyboard };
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

// openStory and checkScreen throw ui-open.cjs's NotOpenedError when the state does not open in time, with the page that hung
// closed; `runScan` then calls them once more.
// A driver is { openStory(storyId) -> {ds, state}, checkStory(ds, worker, {emulatesFocus}) -> result|null, checkUrl(url, ds) -> result|null,
// checkScreen(baseUrl, screen) -> {failed}|result, close() }; a result is {violations: [{rule, target}], raw,
// keyboard: {unreachable, notVisible, trap}}; takeBlocked() -> [{url, where, key}], the requests aborted since the last call
// (UI-WA-24), `key` naming the story or screen state as `story <id>` or `screen <id>`. `runScan` knows nothing else about the browser.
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

// UI-WA-19: the requests of a page in flight, and the count of those that started or ended. Attached right after the page is
// created, so a request made while the document loads is counted. A failed (aborted) request ends like a finished one.
function trackRequests(page) {
  const open = new Set();
  let changes = 0;
  const started = (r) => { open.add(r); changes += 1; };
  const ended = (r) => { open.delete(r); changes += 1; };
  page.on('request', started);
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  return { inFlight: () => open.size, changes: () => changes };
}

// setupTimeoutMs: the bound of a `setup` script, SETUP_TIMEOUT_MS unless a test of the driver narrows it.
// frameProbeTimeoutMs: the bound of the answers a frame owes the axe scan, FRAME_PROBE_TIMEOUT_MS unless a test of the driver widens it.
// focusTimeoutMs: the bound of the wait of the walk for a focus on its way (UI-WA-81), FRAME_READ_TIMEOUT_MS unless a test widens it.
// workers: how many story pages the driver keeps (UI-LAY-8). A story is opened and checked on the page of one worker, the number the
// caller passes as `worker` to openStory and checkStory (0 when it passes none); each worker's page is in a browser context of its
// own. A screen state opens a fresh context of its own whatever the worker (UI-WA-27); the worker that takes it (the third argument of
// checkScreen, optional) first closes its story page, so the pages alive never exceed the worker count (UI-LAY-10): the page is made
// again if the worker opens another story.
// keeping: {story(context, server) -> {reset(), verdict()}, screen(context, id) -> {finish()}} — what a run that keeps results watches the
// browser with (UI-WA-100, UI-WA-102); `verdict` and `finish` give why the state is not kept, or null. The result of a screen then has
// that as `unkept`, and `storyUnkept` gives it for the story last opened.
// navigationTimeoutMs and markerTimeoutMs: the limits of the navigation and of the wait for the marker of Storybook (UI-LAY-15),
// the fixed ones unless a test of the driver narrows them.
async function createDriver(p, { viewport, storybookDir, appOrigin, setupTimeoutMs = SETUP_TIMEOUT_MS, frameProbeTimeoutMs = FRAME_PROBE_TIMEOUT_MS, focusTimeoutMs = FRAME_READ_TIMEOUT_MS, workers = 1, keeping = null, closeTimeoutMs = CLOSE_TIMEOUT_MS, navigationTimeoutMs = opening.NAVIGATION_TIMEOUT_MS, markerTimeoutMs = STORY_TIMEOUT_MS, callTimeoutMs = opening.CALL_TIMEOUT_MS }) {
  const rootMarkAttr = `data-${p.name}-root`;
  const browser = await browserLib.launch();
  const server = browserLib.lazyServer(storybookDir);
  try {
    // The value of the promise, or EXPIRED after `closeTimeoutMs`; a rejection is passed on, a late one is read by the race.
    const bounded = (promise) => raceDeadline(promise, Date.now() + closeTimeoutMs);
    // The browser of the screen states. After a context that did not close, the next state takes a new one; every one is closed at the end.
    let screens = Promise.resolve(browser);
    const relaunched = [];
    const screenBrowser = () => {
      if (screens === null) screens = browserLib.launch().then((b) => { relaunched.push(b); return b; });
      return screens;
    };
    const giveUp = (what) => {
      gaveUp = true;
      screens = null;
      process.stderr.write(`${p.name}: ${what} did not close within ${closeTimeoutMs / 1000} s and is given up\n`);
    };
    // Every aborted request is kept with the state it was made for; the label of a story is completed once its
    // parameters are read. The label is the worker's own, so a request is never charged to the state of another page.
    let blocked = [];
    const pages = [];
    const makeWorker = async () => {
      const w = { label: { text: 'startup' } };
      const context = await browserLib.newContext(await screenBrowser(), viewport, {
        allowOrigin: appOrigin || null,
        onBlocked: (url) => blocked.push({ url, label: w.label }),
      });
      w.context = context;
      const watch = keeping === null ? null : await bounded(keeping.story(context, async () => (await server.get()).url));
      w.watch = watch === EXPIRED ? null : watch;
      w.page = limitPage(await context.newPage(), callTimeoutMs);
      w.waits = newWaits();
      return w;
    };
    // The page of worker 0 is made now, as the one page of the serial driver was; the others on their first story.
    pages[0] = await makeWorker();
    const workerOf = async (worker) => {
      if (worker >= workers) throw new RangeError(`worker ${worker} is outside the ${workers} the driver was made for`);
      if (pages[worker] === undefined) pages[worker] = await makeWorker();
      return pages[worker];
    };
    // UI-LAY-15: the page that hung is closed with its context and never used again; what it asked for is of no state.
    const discard = async (worker, what) => {
      const hung = pages[worker];
      delete pages[worker];
      if (!(await opening.closeHung(hung.context, closeTimeoutMs))) giveUp(`${what}: its browser context`);
      blocked = blocked.filter((b) => b.label !== hung.label);
    };
    const showStory = async (w, storyId) => {
      const { page } = w;
      const { url } = await server.get();
      w.waits = newWaits();
      if (w.watch !== null) w.watch.reset();
      await opening.reached(page.goto(`${url}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`, { timeout: navigationTimeoutMs }), `the story ${storyId}`);
      // Storybook marks the body when the story is shown or when it failed to render.
      await opening.reached(page.waitForSelector('body.sb-show-main, body.sb-show-errordisplay', { state: 'attached', timeout: markerTimeoutMs }), `the story ${storyId}`);
      if ((await page.$('body.sb-show-errordisplay')) !== null) throw new browserLib.BrowserError(`the story ${storyId} failed to render`);
      // UI-WA-55: the story is waited for (content, completed render with its play, quiet DOM) before it is settled, scanned and walked;
      // what is left of the 10 s shared with the root wait goes to checkStory.
      const rendered = await browserLib.waitForStoryRendered(page, storyId);
      w.rootWaitMs = rendered.rootWaitMs;
      if (rendered.lapsed) lapse(w.waits, 'no content came in time');
      if (await browserLib.settle(page, { hideToggle: true })) lapse(w.waits, 'an image did not load in time');
      const params = await page.evaluate((attrs) => ({
        ds: document.body.getAttribute(attrs.ds),
        state: document.body.getAttribute(attrs.state),
      }), p.storyAttrs);
      if (params.ds && params.state) w.label.text = `${params.ds} ${params.state}`;
      return params.ds && params.state ? params : { ds: null, state: null };
    };
    // With `wait`, a root that is absent is waited for (UI-WEB-65, browserLib.waitForRoot); null only after that.
    // UI-LAY-18, UI-LAY-19: what a driver call does with the page of a worker; a page that froze is closed and never used again.
    const onPage = async (worker, what, fn) => {
      const w = await workerOf(worker);
      try {
        return await answered(w.page, what, () => fn(w));
      } catch (e) {
        if (e instanceof opening.NotOpenedError) await discard(worker, what);
        throw e;
      }
    };
    const checkRoot = async (w, ds, wait, story) => {
      const { page } = w;
      const { rootWaitMs } = w;
      w.rootWaitMs = undefined;
      const onLapse = () => lapse(w.waits, 'an image did not load in time');
      const root = wait === true ? await browserLib.waitForRoot(page, ds, p.rootAttr, { hideToggle: true, rootWaitMs, onLapse }) : await browserLib.findRoot(page, ds, p.rootAttr);
      if (root === null) return null;
      await root.evaluate((el, mark) => el.setAttribute(mark, ''), rootMarkAttr);
      // UI-WA-102: a root of zero size is never kept.
      if (keeping !== null && await root.evaluate((el) => { const r = el.getBoundingClientRect(); return r.width === 0 || r.height === 0; })) lapse(w.waits, 'its root has zero size');
      return checkOpenPage(p, page, viewport, rootMarkAttr, null, story, frameProbeTimeoutMs, focusTimeoutMs, w.waits);
    };
    return {
      async openStory(storyId, worker = 0) {
        await workerOf(worker);
        try {
          return await onPage(worker, `story ${storyId}`, (w) => {
            w.label = { text: `story ${storyId}`, key: `story ${storyId}` };
            return showStory(w, storyId);
          });
        } catch (e) {
          if (e instanceof browserLib.BrowserError) throw e;
          // No error of an opening leaves a Node stack trace (UI-LAY-16).
          throw new browserLib.BrowserError(`the story ${storyId} cannot be opened: ${String(e.message).split('\n')[0]}`);
        }
      },
      async checkStory(ds, worker = 0, story = {}) { return onPage(worker, `the story of ${ds}`, (w) => checkRoot(w, ds, true, story)); },
      async storyUnkept(worker = 0) {
        const w = await workerOf(worker);
        if (w.watch === null) return keeping === null ? 'nothing watches it' : UNWATCHED;
        if (w.waits.why !== null) return w.waits.why;
        const verdict = await bounded(underOwnLimit(() => w.watch.verdict(w.page)));
        return verdict === EXPIRED ? UNJUDGED : verdict;
      },
      async checkUrl(url, ds) {
        return onPage(0, `self-test ${ds}`, async (w) => {
          w.label = { text: `self-test ${ds}` };
          w.waits = newWaits();
          await w.page.goto(url);
          await browserLib.settle(w.page, { hideToggle: true });
          return checkRoot(w, ds);
        });
      },
      async checkScreen(baseUrl, screen, worker) {
        if (worker !== undefined && pages[worker] !== undefined) {
          const idle = pages[worker];
          delete pages[worker];
          // The page held the last story only; whatever it still requests is of no state of the run.
          if ((await bounded(idle.context.close().catch(() => {}))) === EXPIRED) giveUp(`the browser context of the stories before screen ${screen.id}`);
        }
        const label = { text: `screen ${screen.id}`, key: `screen ${screen.id}` };
        // UI-WA-27: every state gets a browser context of its own, so a cookie, web storage or service worker set by the
        // `setup` or the steps of one state never reaches the next state or screen. The same blocked-request rule applies.
        const stateContext = await browserLib.newContext(await screenBrowser(), viewport, {
          allowOrigin: appOrigin || null,
          onBlocked: (url) => blocked.push({ url, label }),
        });
        const waits = newWaits();
        let watch = null;
        let judgedResult = null;
        let hung = false;
        // UI-WA-100: the requests are judged before the context closes, which would end the ones still open.
        const judged = async (result) => {
          judgedResult = result;
          if (watch !== null && result.failed === undefined) result.unkept = waits.why !== null ? waits.why : await watch.finish();
          return result;
        };
        let sp = null;
        try {
          if (keeping !== null) {
            const ready = await bounded(keeping.screen(stateContext, screen.id));
            watch = ready === EXPIRED ? { finish: async () => UNWATCHED } : ready;
          }
          sp = limitPage(await stateContext.newPage(), callTimeoutMs);
          return await answered(sp, `the screen ${screen.id}`, scanState);
        } catch (e) {
          hung = hung || e instanceof opening.NotOpenedError;
          throw e;
        } finally {
          // A result that was read stays a finding of the run; it is only not kept.
          const closing = stateContext.close();
          // A page that hung may not let its context close cleanly; that must not replace the reason the state did not open.
          if ((await bounded(hung ? closing.catch(() => {}) : closing)) === EXPIRED) {
            giveUp(`screen ${screen.id}: its browser context`);
            if (judgedResult !== null) judgedResult.unkept = 'its browser context did not close in time';
          }
          // As for a story (discard): the page that hung leaves no line of its requests.
          if (hung) blocked = blocked.filter((b) => b.label !== label);
        }
        async function scanState() {
          const requests = trackRequests(sp);
          let response;
          try {
            response = await opening.reached(sp.goto(`${baseUrl}${screen.path}`, { waitUntil: 'load', timeout: navigationTimeoutMs }), `the screen ${screen.id}`);
          } catch (e) {
            if (e instanceof opening.NotOpenedError) throw e;
            // No answer at all is a failed run, not a status: the application is not what the config says it is.
            throw new browserLib.BrowserError(`the screen ${screen.id} cannot be opened at ${baseUrl}${screen.path}: ${String(e.message).split('\n')[0]}`);
          }
          if (response !== null && response.status() >= 400) return { failed: `status ${response.status()}` };
          // UI-WA-19 UI-WA-47: with no setup the page must settle before the scan, else the screen could not be checked and is not
          // scanned; one deadline of 10 s covers the settle of fonts and images and the wait for quiet, so a page that is blocked from
          // the start ends as the same finding. A setup is the declared readiness and skips the wait.
          if (screen.setup === null || screen.setup === undefined) {
            const deadline = Date.now() + SETTLE_TIMEOUT_MS;
            const images = await raceDeadline(underOwnLimit(() => browserLib.settle(sp)), deadline);
            if (images === EXPIRED || !(await browserLib.waitQuiet(sp, SETTLE_QUIET_MS, deadline, { requests, retryErrors: true }))) return { failed: 'settle' };
            if (images) lapse(waits, 'an image did not load in time');
          } else if (await browserLib.settle(sp)) {
            lapse(waits, 'an image did not load in time');
          }
          // UI-WA-28: the script of the consumer runs in the page after the load, before the steps, and is bounded. The
          // text is sent as an expression, not built with the Function constructor in the page, so a content security
          // policy that forbids eval does not stop it.
          if (screen.setup !== null && screen.setup !== undefined) {
            const arg = { screen: screen.screen, state: screen.state, path: screen.path };
            let error = null;
            const run = underOwnLimit(() => sp.evaluate(`(async function () {\n${screen.setup}\n}).call(undefined, ${JSON.stringify(arg)})`)).catch((e) => { error = e; });
            // UI-WA-30: a script that does not settle in time is the same finding as one that throws. It stays pending in
            // the page; closing the context below ends it.
            if (!(await settlesWithin(run, setupTimeoutMs)) || error !== null) return { failed: 'setup' };
            await settleStep(sp, waits);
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
            await settleStep(sp, waits);
          }
          if (screen.dialog === undefined || screen.dialog === null) return await judged(await checkOpenPage(p, sp, viewport, null, { dialogMark: null, dialogMissing: false }, {}, frameProbeTimeoutMs, focusTimeoutMs, waits));
          // UI-WA-33: the first visible element the selector matches is the dialog. None within 10 s is a missing dialog
          // (axe still runs, the keyboard checks do not); a selector the browser rejects, or any browser failure while it is
          // looked for, is a screen that could not be checked, as for a step.
          const dialogMark = `data-${p.name}-dialog`;
          const found = await tagDialog(sp, screen.dialog, dialogMark);
          if (found === 'failed') return { failed: 'dialog' };
          if (found === 'missing') return await checkOpenPage(p, sp, viewport, null, { dialogMark, dialogMissing: true }, {}, frameProbeTimeoutMs, focusTimeoutMs, waits);
          const result = await checkOpenPage(p, sp, viewport, null, { dialogMark, dialogMissing: false }, {}, frameProbeTimeoutMs, focusTimeoutMs, waits);
          // UI-WA-36: one Escape after the walk, whatever ended it; a dialog element still visible is not closed.
          const dialogTarget = await sp.evaluate(() => window.__uiA11y.rootTarget());
          // UI-WA-86: an Escape sent into a frame says nothing about the dialog.
          const left = await sp.evaluate(() => window.__uiA11y.leaveFrame());
          await sp.keyboard.press('Escape');
          await settleStep(sp, waits);
          // An Escape that navigates takes the page, and the temporary element, away.
          if (left) await sp.evaluate(() => window.__uiA11y.removeAside()).catch(() => {});
          if (await sp.locator(`[${dialogMark}]`).first().isVisible()) result.keyboard.escapeNotClosed = dialogTarget;
          return await judged(result);
        }
      },
      takeBlocked() {
        const taken = blocked.map((b) => ({ url: b.url, where: b.label.text, key: b.label.key }));
        blocked = [];
        return taken;
      },
      async close() {
        if ((await bounded(server.close())) === EXPIRED) giveUp('the server of the Storybook');
        for (const one of [browser, ...relaunched]) {
          if ((await bounded(one.close())) === EXPIRED) giveUp('a browser');
        }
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

// The entries of `screens` whose id the file names, one id per line; an id the config does not list is a usage error.
function narrowedScreens(screens, file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { throw new UsageError(`--screen-ids ${JSON.stringify(file)} is unreadable: ${e.message}`); }
  const wanted = new Set(text.split(/\r?\n/).filter((l) => l !== ''));
  for (const id of wanted) if (!screens.some((s) => s.id === id)) throw new UsageError(`--screen-ids: ${JSON.stringify(id)} is not a listed screen`);
  return screens.filter((s) => wanted.has(s.id));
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

// UI-WA-57, UI-WA-58: whether a story that names `params` holds a state which emulates focus, alone or in a combination. By the passports
// alone, whatever a run selects, so the key of a kept story does not depend on the run (UI-WA-98).
function emulatesFocusOf(p, palette, { ds, state }) {
  const element = ds ? palette.get(ds) : undefined;
  if (element === undefined) return false;
  let shown = [state];
  if (p.combinations) {
    const names = core.stateNames(state);
    const c = names === null ? null : core.combinationOf(element, names);
    if (c === null) return false;
    shown = c.names;
  }
  return element.states.some((s) => s.emulatesFocus === true && shown.includes(s.name));
}

// What a story that opened with `params` is in a run over the elements `wanted`: null when it stands for none of them, {lines} of the
// findings of a story that is not checked, else the state it is checked as (UI-WA-2, UI-WA-57, UI-WA-67).
function judgeStory(p, { map, palette, wanted }, story, component, params) {
  if (!params.ds || !wanted.has(params.ds)) return null;
  if (!map.elements[params.ds].components.includes(component)) return null;
  // UI-WA-67: a story that names a state with no visual is a finding, and is neither scanned nor walked nor counted.
  const hidden = core.noVisualStoryLines(palette, story.importPath, params, Boolean(p.combinations));
  if (hidden.length > 0) return { lines: hidden };
  // UI-WA-2, UI-WEB-267: with combinations (the web layer) the state of a story is the set of names it holds, and a combination story
  // of two or more distinct names is checked like a state story under its token; one that names an undeclared state is not checked.
  let state = params.state;
  let combination = false;
  if (p.combinations) {
    const names = core.stateNames(params.state);
    if (names === null) return null;
    const c = core.combinationOf(palette.get(params.ds), names);
    if (c === null) return null;
    state = c.token;
    combination = names.length > 1;
  }
  if (!palette.get(params.ds).states.some((s) => s.name === state) && !combination) return null;
  return { state, combination, emulatesFocus: emulatesFocusOf(p, palette, params) };
}

// The stories of a run in the serial order: every story of the components that declare an element of it, each once.
function storiesOf(ids, map, readIndex) {
  const components = new Set();
  for (const id of ids) for (const c of (map.elements[id] || { components: [] }).components) components.add(c);
  const index = components.size > 0 ? readIndex() : [];
  const work = [];
  for (const component of [...components].sort(cmp)) {
    for (const story of core.storyFilesOf(component, index)) work.push({ story, component });
  }
  return work;
}

// The text of the raw file of a state (UI-WA-5): that of a kept result is the one its scan wrote (UI-WA-101).
const rawTextOf = (result) => (result.rawText !== undefined ? result.rawText : JSON.stringify(result.raw, null, 2));

// Returns {lines, count}: the sorted finding lines and the number of states (stories and screens) checked.
// o.workers: the page count of UI-LAY-8 (the command reads it from the environment; a caller that passes none gets the serial run).
async function runScan(p, o, createDriverFn) {
  browserLib.resetLost();
  const run = records.createRun(p.name);
  let failure = null;
  let result = null;
  try { result = await browserLib.unlessLost(scanStates(p, o, createDriverFn, run)); } catch (e) { failure = { e }; }
  // UI-WA-118: whatever the run ran into after its browser was lost, it is that loss: one line, and no findings.
  if (browserLib.browserLost()) {
    // UI-WA-117: a run given up never reaches the end of its scan.
    if (browserLib.abandonedRun()) run.publish();
    process.stderr.write(`${run.line(records.LOST)}\n`);
    throw new browserLib.LostError('the browser was lost');
  }
  if (failure !== null) throw failure.e;
  return result;
}

async function scanStates(p, o, createDriverFn, run) {
  const cfg = p.loadConfig(o.root);
  const outDir = uiRoot.dirPath(o.root, o.out);
  // UI-RNA-12, UI-SCB-2: the gate writes to --out too, so it refuses the baselines folder of any entity as compare does.
  core.assertOutOutsideBaselines(o.root, o.out);
  const ids = readIds(p, uiRoot.argPath(o.root, o.elements));
  // UI-WA-93: the listed screens this run scans; without a list, every one. Route coverage below counts them all (UI-WA-95).
  const screens = o.screenIds ? narrowedScreens(cfg.screens, uiRoot.argPath(o.root, o.screenIds)) : cfg.screens;
  const findings = [];
  // UI-WA-41: the route check needs the config and the printed routes only, so it is settled before any browser starts.
  if (o.routes) findings.push(...routeFindings(readRoutes(uiRoot.argRef(o.root, o.routes)), cfg.screens));
  const cutOffs = [];
  const framesLeftOut = [];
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
  // The kept results of a web run (UI-WA-97): what it takes is not scanned, so the browser starts at the first state it lacks.
  const keeper = o.keeper || null;
  if (keeper !== null && keeper.head) run.store(keeper.head());
  let project = null;
  if (ids.length > 0) {
    // UI-WA-99: a run that keeps results judges by the project as it was read with the keys, before anything of the run wrote.
    project = keeper !== null && keeper.project ? keeper.project : core.loadProject(o.root);
    for (const id of ids) if (!project.palette.has(id)) throw new UsageError(`--elements: ${id} is not an element of the palette`);
  }

  // UI-WA-44: with nothing to open (route coverage on, no element, no screen) no browser is started.
  // UI-LAY-11: the count is read where a browser opens, so a run that opens nothing never reads it; still before the browser starts.
  const opens = ids.length > 0 || screens.length > 0;
  const workers = !opens || o.workers !== undefined ? (o.workers === undefined ? 1 : o.workers) : (o.readWorkers ? o.readWorkers() : 1);
  let started = null;
  const driverOptions = { viewport: cfg.viewport, storybookDir: uiRoot.dirPath(o.root, o.storybook, o.root), root: o.root, appOrigin, workers };
  if (keeper !== null && keeper.keeping) driverOptions.keeping = keeper.keeping;
  const getDriver = () => {
    if (started === null) started = Promise.resolve(createDriverFn(driverOptions));
    return started;
  };
  if (opens && keeper === null) await getDriver();
  // UI-WA-103: the store is published once, by the end of the run or, for one given up, ahead of it.
  let published = false;
  const publish = () => {
    if (keeper === null || published) return;
    published = true;
    keeper.finish(uiRoot.dirPath(o.root, o.storybook, o.root));
  };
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
      // UI-WA-105: a run that builds nothing has the kept list.
      work.push(...storiesOf(ids, map, () => (keeper !== null && keeper.index ? keeper.index : core.readStoryIndex(uiRoot.dirPath(o.root, o.storybook, o.root)))));
    }
    for (const screen of screens) {
      // The text of the script is read once per screen; the config reader checked that the file exists (UI-WA-29).
      let setup = null;
      if (screen.setup !== undefined) {
        try { setup = fs.readFileSync(path.join(o.root, ...screen.setup.split('/')), 'utf8'); } catch (e) { throw new UsageError(`screen ${screen.id}: setup ${screen.setup} cannot be read: ${e.message}`); }
      }
      for (const state of statesOf(screen)) work.push({ screen, state, setup });
    }
    // What an item writes is held back in `out`: `effects` (the files and the store) and `notes` (standard error) are carried out in
    // the serial order, and never for a state after the stop of UI-LAY-17.
    const newOut = () => ({ findings: [], count: 0, cutOff: null, covered: null, frames: [], effects: [], notes: [], notOpened: null, word: null, unsure: null, failed: false, kept: [] });
    // UI-WA-117: what may be kept of a state goes to the run record when the state is done, not at its commit in the serial order.
    const recorded = (out, entry) => { if (entry !== null) out.kept.push(entry); };
    // UI-LAY-15, UI-LAY-16, UI-LAY-19: what `attempt(out)` writes is what one attempt of the whole state found. A state whose two
    // attempts failed has only the finding that `failed(out, word)` writes; nothing of a failed attempt is judged or kept.
    const twice = async (state, attempt, failed) => {
      const opened = await opening.openTwice(async () => {
        const out = newOut();
        try {
          await attempt(out);
        } catch (e) {
          // UI-WA-118: a state open when the browser was lost is not tried again.
          await browserLib.stopIfLost(true);
          throw e;
        }
        await browserLib.stopIfLost(out.failed);
        return out;
      });
      if (opened.failed) {
        const out = newOut();
        out.notOpened = state;
        out.word = opened.word;
        failed(out, opened.word);
        return out;
      }
      if (opened.second) opened.value.notes.push(opening.secondAttemptText(state, opened.second));
      return opened.value;
    };
    const runStory = ({ story, component }, worker) => twice(`story ${story.id}`, async (out) => {
      // UI-WA-101: a kept story answers for its `ds` and `state`, and for the result when this run needs one and it has one.
      const held = keeper === null ? null : keeper.story(story, (params) => emulatesFocusOf(p, palette, params));
      const open = async () => (await getDriver()).openStory(story.id, worker);
      const params = held !== null ? held.params : await open();
      const judged = judgeStory(p, { map, palette, wanted }, story, component, params);
      const done = async (result, taken, state) => {
        if (keeper === null) return;
        const unkept = taken || result === null || (result.framesNotScanned || []).length > 0 || result.keyboard.cutOff !== null && result.keyboard.cutOff !== undefined
          ? null : await (await getDriver()).storyUnkept(worker);
        const facts = { params, result, state, taken, unkept, emulatesFocus: emulatesFocusOf(p, palette, params) };
        if (run.recording() && keeper.stageStory) recorded(out, keeper.stageStory(story, facts));
        out.effects.push(() => keeper.storyDone(story, facts));
      };
      if (judged === null || judged.lines !== undefined) {
        if (judged !== null) out.findings.push(...judged.lines);
        if (keeper !== null) {
          const unkept = held !== null ? null : await (await getDriver()).storyUnkept(worker);
          const facts = { params, result: null, state: null, taken: held !== null, unkept, emulatesFocus: emulatesFocusOf(p, palette, params) };
          if (run.recording() && keeper.stageStory) recorded(out, keeper.stageStory(story, facts));
          out.effects.push(() => keeper.storyDone(story, facts));
        }
        return;
      }
      const { state, combination, emulatesFocus } = judged;
      // A combination covers no state: it has no MISSING-STORY of its own (UI-WEB-269).
      if (!combination) out.covered = `${component}\n${params.ds}\n${state}`;
      let result = held !== null ? held.result : null;
      const taken = result !== null;
      if (!taken) {
        const driver = await getDriver();
        // A story taken without a result has not been opened.
        if (held !== null) await open();
        result = await driver.checkStory(params.ds, worker, { emulatesFocus });
      }
      await done(result, taken, `${params.ds} ${state}`);
      if (result === null) { out.failed = true; out.findings.push(`NO-ROOT ${story.importPath} ${params.ds} ${state}`); return; }
      out.count = 1;
      out.findings.push(...resultLines(`${component} ${params.ds} ${state}`, result));
      out.frames = (result.framesNotScanned || []).map((target) => `${params.ds} ${state} ${target}`);
      if (result.keyboard.cutOff !== null && result.keyboard.cutOff !== undefined) out.cutOff = `${params.ds} ${state} ${result.keyboard.cutOff}`;
      out.effects.push(() => core.write(artifactFile(outDir, [...component.split('/'), params.ds, `${state}.json`]), rawTextOf(result)));
    }, (out, word) => {
      // UI-WA-111: a story that did not open may be the one that looks missing, so its component gets no such line.
      out.findings.push(`STORY-FAILED ${component} ${story.id} ${word}`);
      out.unsure = component;
    });
    const runScreen = ({ screen, state, setup }, worker) => {
      // UI-WA-32: `id` is what a finding writes for the screen: the bare id, or <id>/<state-name>.
      const id = state.name === null ? screen.id : `${screen.id}/${state.name}`;
      return twice(`screen ${id}`, async (out) => {
      let result = keeper === null ? null : keeper.screen(id);
      const taken = result !== null;
      if (!taken) result = await (await getDriver()).checkScreen(baseUrl, { id, screen: screen.id, state: state.name, path: state.path, steps: state.steps, setup, dialog: state.dialog, allowEmpty: state.allowEmpty === true }, worker);
      out.count = 1;
      if (run.recording() && keeper !== null && keeper.stageScreen) recorded(out, keeper.stageScreen(id, { result, taken }));
      if (keeper !== null) out.effects.push(() => keeper.screenDone(id, { result, taken }));
      if (result.failed !== undefined) { out.failed = true; out.findings.push(`SCREEN-FAILED - screen ${id} ${result.failed}`); return; }
      out.findings.push(...resultLines(`- screen ${id}`, result, { dialog: state.dialog, allowEmpty: state.allowEmpty === true }));
      out.frames = (result.framesNotScanned || []).map((target) => `screen ${id} ${target}`);
      if (result.keyboard.cutOff !== null && result.keyboard.cutOff !== undefined) out.cutOff = `screen ${id} ${result.keyboard.cutOff}`;
      out.effects.push(() => core.write(artifactFile(outDir, state.name === null ? ['screens', `${screen.id}.json`] : ['screens', screen.id, `${state.name}.json`]), rawTextOf(result)));
      }, (out, word) => out.findings.push(`SCREEN-FAILED - screen ${id} ${word}`));
    };
    // Each slot is {out} or {error} once its item has finished; `next` is the first one not yet carried out.
    const slots = new Array(work.length);
    const stop = opening.createStop();
    let errored = false;
    let next = 0;
    const commit = (out) => { for (const effect of out.effects) effect(); };
    const say = (text) => process.stderr.write(`${p.name}: ${text}\n`);
    const commitInOrder = () => {
      while (next <= stop.last() && slots[next] !== undefined && slots[next].out !== undefined) {
        const { out } = slots[next++];
        commit(out);
        out.notes.forEach(say);
      }
    };
    // A state as UI-WA-112 names it.
    const nameOf = (item) => (item.story !== undefined ? `story ${item.story.id}` : `screen ${item.state.name === null ? item.screen.id : `${item.screen.id}/${item.state.name}`}`);
    let done = 0;
    run.total(work.length);
    // What is finished and not carried out yet waits for a state before it.
    const commitFinished = () => {
      for (; next < work.length && next <= stop.last(); next++) {
        const slot = slots[next];
        if (slot !== undefined && slot.out !== undefined) commit(slot.out);
      }
    };
    run.onAbandon(() => {
      commitFinished();
      publish();
    });
    await runPool(work.length, workers, async (i, worker) => {
      try {
        await browserLib.stopIfLost();
        run.begin(i, nameOf(work[i]));
        const out = work[i].story !== undefined ? await runStory(work[i], worker) : await runScreen(work[i], worker);
        slots[i] = { out };
        if (out.notOpened !== null) stop.add(i);
        run.end(i, { failed: out.notOpened !== null, kept: out.kept }, ++done);
      } catch (e) {
        slots[i] = { error: e };
        errored = true;
      }
      commitInOrder();
    }, () => errored || stop.certain());
    // UI-WA-118: what was done before the loss is published; the failure itself is raised by the caller.
    if (browserLib.browserLost()) {
      commitFinished();
      throw new browserLib.LostError('the browser was lost');
    }
    // The failure of the serial order (UI-LAY-10), unless the serial run had stopped before it. What was finished behind it is still
    // published (UI-WA-103).
    const failure = slots.findIndex((slot) => slot !== undefined && slot.out === undefined);
    if (failure !== -1 && failure < stop.last()) {
      slots.forEach((slot, i) => { if (i > failure && i <= stop.last() && slot !== undefined && slot.out !== undefined) commit(slot.out); });
      throw slots[failure].error;
    }
    const stopped = stop.certain();
    const checked = stopped ? stop.last() + 1 : work.length;
    if (stopped) say(opening.stoppedText(stop.indexes().map((i) => slots[i].out.notOpened), work.length - checked, stop.indexes().some((i) => slots[i].out.word === 'frozen')));
    const unsure = new Set(work.slice(checked).filter((item) => item.story !== undefined).map((item) => item.component));
    const dropped = new Set(work.slice(checked).map(nameOf));
    for (const { out: r } of slots.slice(0, checked)) {
      if (r.unsure !== null) unsure.add(r.unsure);
      findings.push(...r.findings);
      count += r.count;
      if (r.cutOff !== null) cutOffs.push(r.cutOff);
      framesLeftOut.push(...r.frames);
      if (r.covered !== null) covered.add(r.covered);
    }
    if (ids.length > 0) {
      for (const id of ids) {
        for (const state of palette.get(id).states) {
          if (state.noVisual) continue; // UI-WA-67: no story is expected
          for (const component of (map.elements[id] || { components: [] }).components) {
            if (!unsure.has(component) && !covered.has(`${component}\n${id}\n${state.name}`)) findings.push(core.debtMissingStory(map, component, id, state.name, o.release) || `MISSING-STORY ${component} ${id} ${state.name}`);
          }
        }
      }
    }
    // UI-WA-24: the aborted requests are part of the artifact, one line each: <url> <where>.
    const driver = started === null ? null : await started;
    const blocked = (driver !== null && typeof driver.takeBlocked === 'function' ? driver.takeBlocked() : []).filter((b) => !dropped.has(b.key));
    core.write(path.join(outDir, BLOCKED_FILE), sortedUnique(blocked.map((b) => `${b.url} ${b.where}`)).map((l) => `${l}\n`).join(''));
    // UI-WA-26: a walk cut off at the cap is no finding but never silent; the file exists only when one was.
    fs.rmSync(path.join(outDir, CUT_OFF_FILE), { force: true });
    if (cutOffs.length > 0) core.write(path.join(outDir, CUT_OFF_FILE), sortedUnique(cutOffs).map((l) => `${l}\n`).join(''));
    // UI-WA-85: a frame left out of the axe scan is no finding but never silent.
    fs.rmSync(path.join(outDir, FRAMES_FILE), { force: true });
    if (framesLeftOut.length > 0) core.write(path.join(outDir, FRAMES_FILE), sortedUnique(framesLeftOut).map((l) => `${l}\n`).join(''));
  } finally {
    // UI-WA-103: a red or failing run publishes what it scanned or took.
    publish();
    if (started !== null) await started.then((driver) => driver.close(), () => {});
  }
  // how many listed screens `--screen-ids` kept from this run, null without the option
  const notGiven = o.screenIds ? cfg.screens.length - screens.length : null;
  return { lines: sortedUnique(findings), count, notGiven, listed: cfg.screens.length };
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
  const keeper = p.createKeeper ? p.createKeeper(o) : null;
  const result = await runScan(p, Object.assign({}, o, { keeper, readWorkers: () => readWorkerCount(process.env, UsageError) }), (opts) => createDriver(p, opts));
  const out = renderScan(p, result);
  // Never silent: the screens a list kept from the run are counted, on standard error so that the findings keep their bytes.
  if (result.notGiven !== null) process.stderr.write(`${p.name}: ${result.notGiven} of ${result.listed} listed screens not given to scan (--screen-ids)\n`);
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

// `createDriverFn` is the driver, a test gives one with a short limit of a call or one whose page froze (UI-WA-114). A page that
// froze ends the self-test through `main`, with the message of the error: there is no second attempt.
async function cmdSelfTest(p, createDriverFn = (options) => createDriver(p, options)) {
  browserLib.resetLost();
  const lost = () => {
    process.stderr.write(`${records.createRun(p.name, {}).line(records.LOST)}\n`);
    return 1;
  };
  let failure = null;
  let status = 1;
  try { status = await browserLib.unlessLost(selfTest(p, createDriverFn)); } catch (e) { failure = { e }; }
  // UI-WA-118: a lost browser gives no line of the expectations that failed with it.
  if (browserLib.browserLost()) return lost();
  if (failure !== null) throw failure.e;
  return status;
}

async function selfTest(p, createDriverFn) {
  // The browser first: a machine that cannot start one leaves no scratch directory behind.
  const driver = await createDriverFn({ viewport: SELF_TEST_VIEWPORT, storybookDir: os.tmpdir() });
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
  await browserLib.stopIfLost(problems.length > 0);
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

function parseArgs(argv, p) {
  const o = { command: null, root: process.cwd(), elements: null, out: null, storybook: 'storybook-static', routes: null, release: false, screenIds: null };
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
    else if (a === '--screen-ids' && p.screenNarrowing) o.screenIds = value(i++, a);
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
  if (o.screenIds !== null && o.command !== 'scan') throw new UsageError('--screen-ids belongs to scan only');
  if (o.screenIds !== null && o.release) throw new UsageError('--screen-ids and --release exclude each other: a release run scans every listed screen');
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
    const o = parseArgs(process.argv.slice(2), p);
    process.exitCode = o.command === 'scan' ? await cmdScan(p, o) : o.command === 'check-routes' ? cmdCheckRoutes(o) : await cmdSelfTest(p);
  } catch (e) {
    if (e instanceof browserLib.LostError) {
      // Its one line is out already.
      process.exitCode = 1;
    } else if (e instanceof UsageError || e instanceof p.ConfigError) {
      process.stderr.write(`${p.name}: ${e.message}\n`);
      process.exitCode = 2;
    } else if (e instanceof core.FailError || e instanceof browserLib.BrowserError) {
      process.stderr.write(e.message.split('\n').map((l) => `${p.name}: ${l}\n`).join(''));
      process.exitCode = 1;
    } else if (gaveUp) {
      // Rethrown, Node would report it only after the exit below had ended the process with 0.
      process.stderr.write(`${util.inspect(e, { maxStringLength: Infinity })}\n`);
      process.exitCode = 1;
    } else {
      throw e;
    }
  } finally {
    // What was given up may keep the process alive, after a failed run as after any other: it ends, with the exit code of the run, once
    // what it printed is out. The browsers it started end with it. Not at once: Node first reports a rejection that nothing reads, which
    // ends the process with 1 by itself; an exit ahead of it would end it with the code of a run that did not fail.
    if (gaveUp || browserLib.abandonedRun()) setImmediate(() => process.stdout.write('', () => process.stderr.write('', () => process.exit())));
  }
}

// The commands of a layer, bound to its profile; `main` runs the command line.
function bind(p) {
  return {
    runScan: (o, createDriverFn) => runScan(p, o, createDriverFn),
    renderScan: (result) => renderScan(p, result),
    main: () => main(p),
    selfTest: (createDriverFn) => cmdSelfTest(p, createDriverFn),
    resultLines, signature, TAGS, MAX_TABS,
  };
}

module.exports = { bind, createDriver, resultLines, signature, settlesWithin, tagDialog, walk, violationsOf, judgeStory, storiesOf, emulatesFocusOf, UNWATCHED, UNJUDGED, TAGS, MAX_TABS, SETUP_TIMEOUT_MS, FRAME_PROBE_TIMEOUT_MS };
