// tests/lib/ui-a11y-dialog-cases.cjs — the start-element rules of the dialog walk and the dialog lookup of the shared accessibility
// engine, against a scripted page (no browser): shared by tests/lib/ui-web-a11y-cases.cjs and ui-rn-a11y-cases.cjs, which pass
// the fact ids of their layer in `ids` so each case names the fact it checks. Every call is raced against a timer of its own, so
// a walk or a lookup that hangs is a named failure and not a silent end of the file.

'use strict';

const path = require('path');
const { fakePage, inside, outside, body, el, inModal, stop } = require('./ui-a11y-fake-page.cjs');

// The in-page agent of the walk itself, run on a few hand-made elements: its focus guard probe and its snapshot. The walk
// sends installAgent to the page, so a page that only takes the function down gets it.
async function inPageCases({ eq }, core) {
  let agent = null;
  await core.walk({ name: 'gate' }, { async evaluate(fn) { if (fn.name === 'installAgent') { agent = fn; throw new Error('taken'); } } }, {}, 'data-gate-root', {}).catch(() => {});

  const doc = {};
  const body = { localName: 'body', parentElement: null, blur() {} };
  const element = (name, onFocus) => {
    const listeners = new Set();
    const self = {
      name, localName: 'div', parentElement: body, parentNode: { children: [] },
      matches: (selector) => selector !== ':disabled',
      getAttribute: (a) => (a === 'tabindex' ? '0' : a === 'aria-modal' && name === 'modal' ? 'true' : null),
      hasAttribute: () => false,
      closest: () => null,
      getClientRects: () => [{}],
      contains: (other) => other === self,
      addEventListener: (type, fn) => listeners.add(fn),
      removeEventListener: (type, fn) => listeners.delete(fn),
      blur() { if (doc.activeElement === self) doc.activeElement = body; },
      focus() { onFocus(self, () => { doc.activeElement = self; for (const fn of [...listeners]) fn(); }); },
    };
    return self;
  };
  const takes = (self, take) => take();
  const held = element('held', takes);
  const guard = element('guard', (self, take) => { take(); doc.activeElement = held; });
  const noop = element('noop', () => {});
  const drops = element('drops', (self, take) => { take(); doc.activeElement = body; });
  const modal = element('modal', takes);
  // A page that takes focus back when it is lost to nothing: a blur() of this element moves focus on by the next frame.
  const frame = [];
  const reclaims = element('reclaims', takes);
  reclaims.blur = () => { if (doc.activeElement === reclaims) { doc.activeElement = body; frame.push(() => { doc.activeElement = modal; }); } };
  const all = [held, guard, noop, drops];
  Object.assign(doc, {
    body, documentElement: {}, activeElement: body,
    querySelector: () => ({ matches: () => false, querySelectorAll: () => all, getAttribute: () => 'true', getClientRects: () => [{}], parentElement: null, contains: () => false }),
  });

  const saved = { window: global.window, document: global.document, requestAnimationFrame: global.requestAnimationFrame };
  Object.assign(global, { window: { getComputedStyle: () => ({ visibility: 'visible' }) }, document: doc, requestAnimationFrame: (fn) => { for (const task of frame.splice(0)) task(); fn(); } });
  try {
    agent({ mark: 'data-gate-root', temp: 'data-gate-temp', dialog: false });
    const a11y = global.window.__uiA11y;
    const ids = a11y.rootStops();
    const names = async (list) => (await a11y.guards(list)).map((id) => all[ids.indexOf(id)].name).join(' ');
    eq('UI-WA-64 only the element that got focus and passed it on is a guard: not one that keeps it, whose focus() does nothing, or that drops it to body', 'guard', await names(ids));
    doc.activeElement = modal;
    eq('UI-WA-64 the verdict does not depend on the order of the candidates or on where focus stood', 'guard', await names([...ids].reverse()));
    eq('UI-WA-64 the probe puts focus back', 'modal', doc.activeElement.name);
    doc.activeElement = held;
    eq('UI-WA-64 an element whose focus() does nothing while another element stays focused is no guard', '', await names([ids[all.indexOf(noop)]]));
    doc.activeElement = reclaims;
    eq('UI-WA-64 a page that takes back lost focus does not make an element that keeps focus a guard', '', await names([ids[all.indexOf(held)]]));
    a11y.modalStory();
    doc.activeElement = body;
    eq('UI-WA-63 focus on body in a modal story is named body', JSON.stringify({ kind: 'body', target: 'body' }), JSON.stringify(a11y.snapshot()));
  } finally {
    Object.assign(global, saved);
  }
}

async function dialogCases({ check, eq }, repo, ids) {
  const core = require(path.join(repo, 'stack', 'ui', 'tooling', 'ui-a11y-core.cjs'));
  const bounded = async (label, promise) => {
    let timer;
    const hung = new Promise((resolve) => { timer = setTimeout(() => resolve('hung'), 5000); });
    try {
      const r = await Promise.race([promise, hung]);
      check(`${label} (finishes)`, r !== 'hung');
      return r === 'hung' ? null : r;
    } finally { clearTimeout(timer); }
  };
  const p = { name: 'gate' };
  const VIEW = { width: 100, height: 100 };
  const run = (label, opts) => bounded(label, core.walk(p, fakePage(opts), VIEW, 'data-gate-dialog', { dialog: true, isScreen: true }));

  // ---- the start element (ids.walk): visited; judged only when Tab lands on it again and it is interactive
  let r = await run(`${ids.walk} start element without a ring`, { start: inside(1), tabs: [inside(2), inside(1)], interactive: [el(1), el(2)], noRing: [1] });
  eq(`${ids.walk} the start element is judged when Tab lands on it again: one not-visible, nothing unreachable, no escape`, JSON.stringify({ n: ['t1'], u: [], f: null, e: false }), JSON.stringify({ n: r.notVisible, u: r.unreachable, f: r.focusEscaped, e: r.empty }));
  r = await run(`${ids.walk} start element with a ring`, { start: inside(1), tabs: [inside(2), inside(1)], interactive: [el(1), el(2)] });
  eq(`${ids.walk} a start element with a ring is no finding`, '[]', JSON.stringify(r.notVisible));
  r = await run(`${ids.walk} focus leaves`, { start: inside(1), tabs: [outside('body > a')], interactive: [el(1), el(2)], noRing: [1] });
  eq(`${ids.walk} focus leaving the dialog: the start element is not judged, the rest is not reported unreachable`, JSON.stringify({ n: [], u: [], f: 'body > a' }), JSON.stringify({ n: r.notVisible, u: r.unreachable, f: r.focusEscaped }));
  r = await run(`${ids.walk} cap`, { start: inside(1), tabs: (i) => inside(10 + i), interactive: [el(1)], noRing: [1] });
  eq(`${ids.walk} a walk cut off at the cap does not judge the start element either`, JSON.stringify({ n: [], cut: true }), JSON.stringify({ n: r.notVisible, cut: r.cutOff !== null }));
  r = await run(`${ids.walk} start outside`, { start: outside('body > button#open'), tabs: [inside(1)], interactive: [el(1)] });
  eq(`${ids.walk} focus outside the dialog at the start ends the walk at once, naming the element`, JSON.stringify({ f: 'body > button#open', u: [] }), JSON.stringify({ f: r.focusEscaped, u: r.unreachable }));
  r = await run(`${ids.walk} start on body`, { start: body, tabs: [inside(1)], interactive: [el(1)] });
  eq(`${ids.walk} nothing focused at the start is focus escaped, naming body`, 'body', r.focusEscaped);

  // ---- KEYBOARD-EMPTY (ids.empty): the start element is not a reached element
  r = await run(`${ids.empty} container`, { start: inside(1), tabs: [inside(1)], interactive: [] });
  eq(`${ids.empty} focus on a container and no interactive element is empty`, JSON.stringify({ e: true, n: [], f: null }), JSON.stringify({ e: r.empty, n: r.notVisible, f: r.focusEscaped }));
  r = await run(`${ids.empty} only interactive element focused`, { start: inside(1), tabs: [inside(1)], interactive: [el(1)] });
  eq(`${ids.empty} a dialog whose only interactive element holds focus is not empty`, false, r.empty);
  r = await run(`${ids.empty} reached by Tab`, { start: inside(1), tabs: [inside(2), inside(1)], interactive: [] });
  eq(`${ids.empty} an element reached by Tab is not empty even if the list says none`, false, r.empty);
  const story = await bounded(`${ids.empty} story`, core.walk(p, fakePage({ start: body, tabs: [body], interactive: [] }), VIEW, 'data-gate-root', { dialog: false, isScreen: false }));
  eq(`${ids.empty} a walk that is not a screen's is never empty`, false, story.empty);
  const screen = await bounded(`${ids.empty} screen`, core.walk(p, fakePage({ start: body, tabs: [body], interactive: [] }), VIEW, null, { dialog: false, isScreen: true }));
  eq(`${ids.empty} a screen whose first Tab leaves the page and that has no interactive element is empty`, true, screen.empty);

  // ---- the walk of a story: dialog mode of a modal element (UI-WA-60..65) and its focus guards (UI-WA-64)
  const walk = async (label, opts) => {
    const page = fakePage(Object.assign({ start: body }, opts));
    const result = await bounded(label, core.walk(p, page, VIEW, 'data-gate-root', opts.walk || {}));
    return Object.assign({ keys: page.presses.join(' ') }, result);
  };
  const told = (w) => JSON.stringify({ u: w.unreachable, n: w.notVisible, t: w.trap, f: w.leak });
  const clean = told({ unreachable: [], notVisible: [], trap: null, leak: null });
  const two = [el(1), el(2)];

  let w = await walk('UI-WA-62 cycle', { modal: true, tabs: [inside(1), inside(2), inside(1)], interactive: two });
  eq('UI-WA-62 cycling inside the modal is its expected end: no finding and no Escape', `${clean} Tab Tab Tab`, `${told(w)} ${w.keys}`);
  w = await walk('UI-WA-11 non-modal', { tabs: [inside(1), inside(2), inside(1)], interactive: two });
  eq('UI-WA-11 UI-WA-60 the same cycle in a story without a modal is still a trap', 't1', w.trap);
  w = await walk('UI-WA-61 seek', { modal: true, tabs: [outside('body > a'), inModal(9), inside(1), inside(2), inModal(9), inside(1)], interactive: two, noRing: [9] });
  eq('UI-WA-61 the walk passes to the judged area and through the rest of the modal, judging neither', clean, told(w));
  w = await walk('UI-WA-61 ring', { modal: true, tabs: [inside(1), inside(1)], interactive: two, noRing: [1] });
  eq('UI-WA-61 a control of the area without a ring, and one the walk does not reach, are findings', told({ unreachable: ['t2'], notVisible: ['t1'], trap: null, leak: null }), told(w));
  w = await walk('UI-WA-62 escape', { modal: true, tabs: [inside(1), inside(1), inside(2), inside(1)], interactive: two });
  eq('UI-WA-62 a control holding Tab hides nothing: one Escape and Tab while a control is unreached', `${clean} Tab Tab Escape Tab Tab`, `${told(w)} ${w.keys}`);
  w = await walk('UI-WA-62 escape leaves', { modal: true, tabs: [inside(1), inside(1), outside('body > a')], interactive: two, rootStops: [7], guards: [7] });
  eq('UI-WA-62 UI-WA-63 the Tab after that Escape leaving the modal is no leak, even with a guard', told({ unreachable: ['t2'], notVisible: [], trap: null, leak: null }), told(w));
  w = await walk('UI-WA-63 leak', { modal: true, tabs: [inside(1), outside('body > a')], interactive: two, rootStops: [7], guards: [7] });
  eq('UI-WA-63 leaving the modal past a guard of the root is a leak, and nothing is reported unreachable', told({ unreachable: [], notVisible: [], trap: null, leak: 'body > a' }), told(w));
  w = await walk('UI-WA-63 no trap', { modal: true, tabs: [inside(1), inside(2), body], interactive: two, rootStops: [2] });
  eq('UI-WA-63 UI-WA-65 a modal with no guard that lets focus leave is clean', clean, told(w));
  w = await walk('UI-WA-63 held', { modal: true, tabs: [inModal(7), inside(1), body], interactive: [el(1)], rootStops: [7], guards: [7] });
  eq('UI-WA-64 an element Tab held focus on is no guard', clean, told(w));
  w = await walk('UI-WA-64 held outside', { modal: true, tabs: [outside('body > div', 7), inside(1), outside('body > a')], interactive: [el(1)], rootStops: [7], guards: [7] });
  eq('UI-WA-64 an element outside the modal that Tab held during the seek is no guard in play', clean, told(w));
  w = await walk('UI-WA-64 held before Escape', { modal: true, tabs: [outside('body > div', 7), outside('body > div', 7), inside(1), outside('body > a')], interactive: [el(1)], rootStops: [7], guards: [7] });
  eq('UI-WA-64 nor is one the seek held before its Escape', `${clean} Tab Tab Escape Tab Tab`, `${told(w)} ${w.keys}`);
  w = await walk('UI-WA-64 guards', { modal: true, tabs: [inside(1), inside(2), inside(1)], interactive: [stop(5), el(1), el(2), stop(6)], guards: [5, 6] });
  eq('UI-WA-64 a guard is never unreachable', clean, told(w));
  w = await walk('UI-WA-64 ordinary', { tabs: [inside(1), body], interactive: [el(1), stop(5), stop(6), el(3)], guards: [5] });
  eq('UI-WA-64 in a story without a modal a guard is none either, a tabindex="0" element that keeps focus and another element are', JSON.stringify(['t6', 't3']), JSON.stringify(w.unreachable));
  w = await bounded('UI-WA-64 screen', core.walk(p, fakePage({ start: body, tabs: [inside(1), body], interactive: [el(1), stop(5)], guards: [5], modal: true }), VIEW, null, { isScreen: true }));
  eq('UI-WA-60 UI-WA-64 a screen has no guard rule and no dialog mode', JSON.stringify(['t5']), JSON.stringify(w.unreachable));
  const painted = { emulatesFocus: true };
  w = await walk('UI-WA-57 modal', { walk: painted, modal: true, tabs: [inside(1), inside(1)], interactive: two, noRing: [1] });
  eq('UI-WA-57 UI-WA-61 a modal story whose state emulates focus is not judged for a visible focus, a control it does not reach still is', told({ unreachable: ['t2'], notVisible: [], trap: null, leak: null }), told(w));
  w = await walk('UI-WA-57 modal leak', { walk: painted, modal: true, tabs: [inside(1), outside('body > a')], interactive: two, rootStops: [7], guards: [7], noRing: [1] });
  eq('UI-WA-57 UI-WA-63 and its leak past a guard is still a finding', told({ unreachable: [], notVisible: [], trap: null, leak: 'body > a' }), told(w));
  w = await walk('UI-WA-62 empty', { modal: true, tabs: [body], interactive: [] });
  eq('UI-WA-62 a modal with no interactive element gives no finding', clean, told(w));
  eq('UI-WA-63 a story writes DIALOG-FOCUS-ESCAPED with its component, element and state', 'DIALOG-FOCUS-ESCAPED c DS-X default body',
    core.resultLines('c DS-X default', { violations: [], keyboard: { unreachable: [], notVisible: [], trap: null, leak: 'body' } }).join('\n'));

  await inPageCases({ eq }, core);

  // ---- the dialog lookup (ids.dialog): found, missing, failed
  const locatorPage = (impl) => ({ locator: () => impl, async waitForTimeout() { await new Promise((resolve) => setTimeout(resolve, 1)); } });
  const visibleAt = (visible) => ({ async count() { return visible.length; }, nth: (i) => ({ async isVisible() { return visible[i]; }, async evaluate() {} }) });
  eq(`${ids.dialog} the first visible match is the dialog`, 'found', await bounded(`${ids.dialog} found`, core.tagDialog(locatorPage(visibleAt([false, true])), '#d', 'data-m', 50)));
  eq(`${ids.dialog} a valid selector with no visible match in time is missing`, 'missing', await bounded(`${ids.dialog} missing`, core.tagDialog(locatorPage(visibleAt([false])), '#d', 'data-m', 30)));
  eq(`${ids.dialog} a selector the browser rejects is failed, not missing`, 'failed', await bounded(`${ids.dialog} rejected`, core.tagDialog(locatorPage({ async count() { throw new Error('Unexpected token "#" while parsing selector "##"'); } }), '##', 'data-m', 30)));
  eq(`${ids.dialog} any other browser failure while looking is failed, not missing`, 'failed', await bounded(`${ids.dialog} closed`, core.tagDialog(locatorPage({ async count() { return 1; }, nth: () => ({ async isVisible() { throw new Error('Target page, context or browser has been closed'); } }) }), '#d', 'data-m', 30)));
}

module.exports = { dialogCases };
