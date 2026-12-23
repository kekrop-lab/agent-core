// tests/lib/ui-a11y-dialog-cases.cjs — the start-element rules of the dialog walk and the dialog lookup of the shared accessibility
// engine, against a scripted page (no browser): shared by tests/lib/ui-web-a11y-cases.cjs and ui-rn-a11y-cases.cjs, which pass
// the fact ids of their layer in `ids` so each case names the fact it checks. Every call is raced against a timer of its own, so
// a walk or a lookup that hangs is a named failure and not a silent end of the file.

'use strict';

const path = require('path');
const { fakePage, native, framed, inside, outside, body, el, inModal, stop } = require('./ui-a11y-fake-page.cjs');

// The in-page agent of the walk itself, run on a few hand-made elements: its focus guard probe and its snapshot. The walk
// sends installAgent to the page, so a page that only takes the function down gets it.
async function inPageCases({ eq }, core) {
  let agent = null;
  await core.walk({ name: 'gate' }, { async evaluate(fn) { if (fn.name === 'installAgent') { agent = fn; throw new Error('taken'); } } }, {}, 'data-gate-root', {}).catch(() => {});

  const doc = {};
  const body = { localName: 'body', parentElement: null, blur() {} };
  // The element root of the story, which holds every element below.
  const root = { matches: () => false, getAttribute: () => 'true', getClientRects: () => [{}], parentElement: null };
  const element = (name, onFocus) => {
    const listeners = new Set();
    const self = {
      name, localName: 'div', parentElement: root, parentNode: { children: [] }, shadowRoot: null,
      matches: (selector) => selector !== ':disabled' && selector !== '[inert]',
      getAttribute: (a) => (a === 'tabindex' ? '0' : a === 'aria-modal' && name === 'modal' ? 'true' : null),
      hasAttribute: () => false,
      getClientRects: () => [{}],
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
    querySelector: () => root, querySelectorAll: () => all,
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

  // ---- the start element (ids.start): visited; judged only when Tab lands on it again and it is interactive
  let r = await run(`${ids.start} start element without a ring`, { start: inside(1), tabs: [inside(2), inside(1)], interactive: [el(1), el(2)], noRing: [1] });
  eq(`${ids.start} the start element is judged when Tab lands on it again: one not-visible, nothing unreachable, no escape`, JSON.stringify({ n: ['t1'], u: [], f: null, e: false }), JSON.stringify({ n: r.notVisible, u: r.unreachable, f: r.focusEscaped, e: r.empty }));
  r = await run(`${ids.start} start element with a ring`, { start: inside(1), tabs: [inside(2), inside(1)], interactive: [el(1), el(2)] });
  eq(`${ids.start} a start element with a ring is no finding`, '[]', JSON.stringify(r.notVisible));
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

  // ---- the walk of a screen state from where its steps left the focus (UI-WA-69, UI-WA-70)
  const screenWalk = async (label, opts) => {
    const page = fakePage(opts);
    const result = await bounded(label, core.walk(p, page, VIEW, null, { isScreen: true }));
    return Object.assign({ keys: page.presses.join(' '), blurs: page.blurs.join(' ') }, result);
  };
  const seen = (w) => JSON.stringify({ u: w.unreachable, n: w.notVisible, t: w.trap, e: w.empty });
  const none = seen({ unreachable: [], notVisible: [], trap: null, empty: false });
  let s = await screenWalk('UI-WA-69 two legs', { start: inside(2), tabs: [inside(3), body, inside(1), inside(2)], interactive: [el(1), el(2), el(3)], noRing: [2] });
  eq('UI-WA-69 UI-WA-70 the walk goes on from the document start and ends on the start element, judged there; nothing before it is unreachable', `${seen({ unreachable: [], notVisible: ['t2'], trap: null, empty: false })} Tab Tab Tab Tab`, `${seen(s)} ${s.keys}`);
  s = await screenWalk('UI-WA-69 end', { start: inside(2), tabs: [inside(3), body, inside(3)], interactive: [el(2), el(3)] });
  eq('UI-WA-69 an element of the first leg met in the second is its end: no Escape and no trap', `${none} Tab Tab Tab`, `${seen(s)} ${s.keys}`);
  s = await screenWalk('UI-WA-69 trap', { start: inside(2), tabs: [body, inside(1), inside(4), inside(1), inside(4)], interactive: [el(1), el(2), el(4)] });
  eq('UI-WA-69 a trap inside the second leg is a trap, after one Escape and Tab', `${seen({ unreachable: [], notVisible: [], trap: 't4', empty: false })} Tab Tab Tab Tab Escape Tab`, `${seen(s)} ${s.keys}`);
  s = await screenWalk('UI-WA-69 release end', { start: inside(2), tabs: [body, inside(1), inside(1), inside(2)], interactive: [el(1), el(2)] });
  eq('UI-WA-69 the Tab after an Escape of the second leg that lands on an element of the first ends it, no trap', `${none} Tab Tab Tab Escape Tab`, `${seen(s)} ${s.keys}`);
  s = await screenWalk('UI-WA-69 release per leg', { start: inside(2), tabs: [inside(3), inside(3), inside(4), body, inside(1), inside(1), inside(5), inside(2)], interactive: [el(1), el(2), el(3), el(4), el(5)] });
  eq('UI-WA-69 a release spent in the first leg does not make a control that closes on Escape in the second a trap', `${none} Tab Tab Escape Tab Tab Tab Tab Escape Tab Tab`, `${seen(s)} ${s.keys}`);
  s = await screenWalk('UI-WA-69 cap', { start: inside(500), tabs: (i) => (i === 150 ? body : inside(i < 150 ? i : 1000 + i)), interactive: [el(1), el(999)] });
  eq('UI-WA-69 the 200 presses cover both legs: cut off, nothing unreachable', JSON.stringify({ c: 200, k: 200, u: [] }), JSON.stringify({ c: s.cutOff, k: s.keys.split(' ').length, u: s.unreachable }));
  s = await screenWalk('UI-WA-70 container', { start: inside(9), tabs: [body], interactive: [] });
  eq('UI-WA-70 a container that holds focus does not make a screen with nothing interactive non-empty', seen({ unreachable: [], notVisible: [], trap: null, empty: true }), seen(s));
  s = await screenWalk('UI-WA-70 not landed', { start: inside(1), tabs: [body], interactive: [el(1)], noRing: [1] });
  eq('UI-WA-70 the start element Tab never lands on counts as reached and is not judged', none, seen(s));
  s = await screenWalk('UI-WA-69 body', { start: body, tabs: [inside(1), body], interactive: [el(1)] });
  eq('UI-WA-69 with nothing focused after the steps there is one leg', `${none} Tab Tab`, `${seen(s)} ${s.keys}`);

  // ---- judging in the first leg without the page seeing focus leave (UI-WA-71, UI-WA-72)
  const judged = (w) => `${JSON.stringify(w.notVisible)} ${w.blurs}`;
  const one = { start: inside(1), tabs: [inside(2), body, inside(1)], interactive: [el(1), el(2)] };
  s = await screenWalk('UI-WA-71 look', { start: inside(1), tabs: [inside(2), body, inside(3), inside(1)], interactive: [el(1), el(2), el(3)] });
  eq('UI-WA-71 a look that goes when focus moves next to the element is visible at once; the second leg judges as before', '[] aside:2 seen:3 seen:1', judged(s));
  s = await screenWalk('UI-WA-71 wrapper look', Object.assign({ wrapperLook: [2] }, one));
  eq('UI-WA-71 a look a wrapper draws is found by removing focus unseen', '[] aside:2 quiet:2 seen:1', judged(s));
  s = await screenWalk('UI-WA-71 listener look', Object.assign({ listenerLook: [2] }, one));
  eq('UI-WA-71 a look the page draws from its own listeners is found by the comparison the page sees', '[] aside:2 quiet:2 seen:2 seen:1', judged(s));
  s = await screenWalk('UI-WA-72 no look', Object.assign({ noRing: [2] }, one));
  eq('UI-WA-72 no comparison differs: reported', '["t2"] aside:2 quiet:2 seen:2 seen:1', judged(s));
  s = await screenWalk('UI-WA-72 closed seen', Object.assign({ listenerLook: [2], closes: { 2: 'seen' } }, one));
  eq('UI-WA-72 an element gone after the last comparison has no focus look', '["t2"] aside:2 quiet:2 seen:2 seen:1', judged(s));
  s = await screenWalk('UI-WA-72 closed quiet', Object.assign({ noRing: [2], closes: { 2: 'quiet' } }, one));
  eq('UI-WA-72 pixels that differ because the element is gone are no focus look, and no comparison follows', '["t2"] aside:2 quiet:2 seen:1', judged(s));
  s = await screenWalk('UI-WA-72 reopened', Object.assign({ noRing: [2], closes: { 2: 'quiet' }, reopens: [2] }, one));
  eq('UI-WA-72 an element that focus can return to is compared further', '["t2"] aside:2 quiet:2 seen:2 seen:1', judged(s));
  s = await screenWalk('UI-WA-71 body', { start: body, tabs: [inside(1), body], interactive: [el(1)] });
  eq('UI-WA-71 a walk from the document start judges as before', '[] seen:1', judged(s));
  const closed = { start: inside(2), tabs: [inside(3), body, inside(3)], interactive: [el(1), el(2), el(3)] };
  s = await screenWalk('UI-WA-70 closed', Object.assign({ hidden: [1] }, closed));
  eq('UI-WA-70 an unreached element no longer rendered when the walk is over is not reported', '[]', JSON.stringify(s.unreachable));
  s = await screenWalk('UI-WA-70 rendered', closed);
  eq('UI-WA-70 an unreached element still rendered is reported', '["t1"]', JSON.stringify(s.unreachable));
  s = await screenWalk('UI-WA-70 from the start', { start: body, tabs: [inside(1), body], interactive: [el(1), el(2)], hidden: [2] });
  eq('UI-WA-70 a walk from the document start reports as before', '["t2"]', JSON.stringify(s.unreachable));

  // UI-WA-80: a host that delegates focus never holds it; it is reached through an element inside its shadow root.
  const pair = Object.assign(el(1), { within: [2, 3] });
  s = await screenWalk('UI-WA-80 reached', { start: body, tabs: [inside(2), inside(3), body], interactive: [pair, el(2), el(3)] });
  eq('UI-WA-80 a delegating host is reached through the elements of its shadow root', `${none} Tab Tab Tab`, `${seen(s)} ${s.keys}`);
  s = await screenWalk('UI-WA-80 missed', { start: body, tabs: [inside(4), body], interactive: [pair, el(2), el(3), el(4)] });
  eq('UI-WA-80 a delegating host with no element of its shadow root reached is unreachable with them', '["t1","t2","t3"]', JSON.stringify(s.unreachable));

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

  // ---- the inner stops of a native control (UI-WA-73, UI-WA-74)
  const tabbed = (n, snap) => Array.from({ length: n }, () => snap);
  const d = native(1);
  s = await screenWalk('UI-WA-73 move', { start: body, tabs: [...tabbed(4, d), inside(2), body], interactive: two });
  eq('UI-WA-73 presses that stay on a native control are no revisit: no Escape, and the control is judged once', `${none} Tab Tab Tab Tab Tab Tab seen:1 seen:2`, `${seen(s)} ${s.keys} ${s.blurs}`);
  s = await screenWalk('UI-WA-73 bound', { start: body, tabs: [...tabbed(21, d), inside(2), body], interactive: two });
  eq('UI-WA-73 twenty presses that stay on it are within the bound, and focus that leaves then is no trap', none, seen(s));
  s = await screenWalk('UI-WA-73 held', { start: body, tabs: [d], interactive: two });
  eq('UI-WA-73 a control that really holds Tab is a trap after one Escape and Tab', `t1 ${'Tab '.repeat(22)}Escape Tab`, `${s.trap} ${s.keys}`);
  s = await screenWalk('UI-WA-73 back', { start: body, tabs: [d, inside(2), d, d, inside(2)], interactive: two });
  eq('UI-WA-73 a press that comes back to the control from another element is a revisit', 't2 Tab Tab Tab Escape Tab Tab', `${s.trap} ${s.keys}`);
  s = await screenWalk('UI-WA-74 in place', { start: d, tabs: [d, d, body, d], interactive: [el(1)], noRing: [1] });
  eq('UI-WA-74 on the start element a press that stays is a move: judged only when Tab lands on it from elsewhere', `${seen({ unreachable: [], notVisible: ['t1'], trap: null, empty: false })} Tab Tab Tab Tab`, `${seen(s)} ${s.keys}`);
  s = await screenWalk('UI-WA-74 cap', { start: body, tabs: (i) => native(10 + Math.floor(i / 4)), interactive: [] });
  eq('UI-WA-74 the presses inside a control count towards the cap of 200', JSON.stringify({ c: 50, k: 200, t: null }), JSON.stringify({ c: s.cutOff, k: s.keys.split(' ').length, t: s.trap }));
  w = await walk('UI-WA-74 modal', { modal: true, tabs: [d, d, d, inside(2), d], interactive: two, noRing: [2] });
  eq('UI-WA-74 a modal story walks through the control and judges the one after it', told({ unreachable: [], notVisible: ['t2'], trap: null, leak: null }), told(w));
  w = await walk('UI-WA-74 modal release', { modal: true, tabs: [d, inside(2), d, d, d, inside(3), d], interactive: [el(1), el(2), el(3)] });
  eq('UI-WA-74 the Tab after the Escape of a modal story moves inside the control too, and the walk goes on', clean, told(w));
  // The control at press 1 is met again at press 181; the Tabs after the one Escape stay inside it past the cap.
  const late = (i) => (i === 0 || i >= 180 ? d : inside(100 + i));
  const cutInside = JSON.stringify({ c: 180, k: 200, t: null, u: [] });
  const cutOff = (x) => JSON.stringify({ c: x.cutOff, k: x.keys.split(' ').filter((k) => k === 'Tab').length, t: x.trap, u: x.unreachable });
  s = await screenWalk('UI-WA-73 release cap', { start: body, tabs: late, interactive: two });
  eq('UI-WA-9 UI-WA-73 the moves inside a control after the Escape stop at the 200th press: a walk cut off, not a trap', cutInside, cutOff(s));
  w = await walk('UI-WA-73 modal release cap', { modal: true, tabs: late, interactive: two });
  eq('UI-WA-9 UI-WA-73 in a modal story too', JSON.stringify({ c: 180, k: 200, t: null, u: [] }), cutOff(w));
  s = await screenWalk('UI-WA-87 unreadable', { start: body, tabs: [framed(1), body], interactive: [] });
  eq('UI-WA-87 an `iframe` that Tab reached counts, also when its frame cannot be read: the screen is not empty', false, s.empty);
  s = await screenWalk('UI-WA-87 unreadable start', { start: framed(1), tabs: [body], interactive: [] });
  eq('UI-WA-87 UI-WA-82 a frame that cannot be read adds nothing to the `iframe` the walk started on: the screen is empty', true, s.empty);
  // A revisit at the 200th press: neither the Escape nor its Tab follows.
  s = await screenWalk('UI-WA-9 release at cap', { start: body, tabs: (i) => inside(i === 199 ? 100 : i), interactive: two });
  eq('UI-WA-9 a revisit on the 200th press is a walk cut off: no Escape and no further Tab', JSON.stringify({ c: 199, k: 200, t: null, u: [] }), cutOff(s));
  eq('UI-WA-9 and no Escape is pressed', false, s.keys.includes('Escape'));
  w = await walk('UI-WA-74 modal seek', { modal: true, tabs: [...tabbed(3, { kind: 'modal', id: 9, native: true }), inside(1), inside(1)], interactive: [el(1)] });
  eq('UI-WA-74 a control outside the judged area is passed through without an Escape', `${clean} Tab Tab Tab Tab Tab`, `${told(w)} ${w.keys}`);
  r = await run('UI-WA-74 dialog', { start: native(3), tabs: [native(3), native(3), inside(2), native(3)], interactive: [el(2), el(3)], noRing: [2] });
  eq('UI-WA-74 a dialog walk moves inside its start element and judges the control after it', JSON.stringify({ n: ['t2'], u: [], f: null }), JSON.stringify({ n: r.notVisible, u: r.unreachable, f: r.focusEscaped }));
  r = await run('UI-WA-73 dialog held', { start: d, tabs: [d], interactive: two });
  eq('UI-WA-73 a dialog whose control holds Tab ends as it does for any element', JSON.stringify({ u: ['t2'], t: null }), JSON.stringify({ u: r.unreachable, t: r.trap }));

  // ---- a frame that cannot be read gets a fixed number of presses (UI-WA-82), in both gates
  const f = framed(1);
  s = await screenWalk('UI-WA-82 bound', { start: body, tabs: [...tabbed(21, f), inside(2), body], interactive: two });
  eq('UI-WA-81 UI-WA-82 twenty presses that stay on an unreadable frame are moves inside it: no Escape, the iframe judged once', `${none} seen:1 seen:2`, `${seen(s)} ${s.blurs}`);
  s = await screenWalk('UI-WA-82 held', { start: body, tabs: [f], interactive: two });
  eq('UI-WA-82 a further press that stays is a revisit: a trap after one Escape and Tab', `t1 ${'Tab '.repeat(22)}Escape Tab`, `${s.trap} ${s.keys}`);
  const throwing = Object.assign(fakePage({ start: body, tabs: [...tabbed(3, f), inside(2), body], interactive: two }), { evaluateHandle: async () => { throw new Error('the frame is gone'); } });
  const gone = await bounded('UI-WA-82 throws', core.walk(p, throwing, VIEW, null, { isScreen: true }));
  eq('UI-WA-82 a frame that cannot be read because the driver fails never fails the walk', JSON.stringify({ u: [], t: null }), JSON.stringify({ u: gone.unreachable, t: gone.trap }));
  r = await run('UI-WA-82 dialog', { start: f, tabs: [f, f, inside(2), f], interactive: two, noRing: [2] });
  eq('UI-WA-82 a dialog walk that starts on a frame moves inside it and judges the control after it', JSON.stringify({ n: ['t2'], u: [], f: null }), JSON.stringify({ n: r.notVisible, u: r.unreachable, f: r.focusEscaped }));

  // ---- `body` in a native modal dialog (UI-WA-75), the same rule in both gates
  const two75 = [el(1), el(2)];
  const got = (w) => JSON.stringify({ n: w.notVisible, u: w.unreachable, f: w.focusEscaped });
  const fine = JSON.stringify({ n: [], u: [], f: null });
  const onPage = JSON.stringify({ n: [], u: [], f: 'body' });
  const keyed = async (label, opts) => {
    const page = fakePage(opts);
    const result = await bounded(label, core.walk(p, page, VIEW, 'data-gate-dialog', { dialog: true, isScreen: true }));
    return Object.assign({ keys: page.presses.length }, result);
  };
  r = await keyed('UI-WA-75 cycle', { nativeModal: true, start: inside(1), tabs: [inside(2), body, inside(1)], interactive: two75 });
  eq('UI-WA-75 body after the last control of a native modal is no escape: Tab again, the visited element ends the walk', `${fine} 3`, `${got(r)} ${r.keys}`);
  r = await keyed('UI-WA-75 bound', { nativeModal: true, start: inside(1), tabs: [inside(2), body, body, body, inside(1)], interactive: two75 });
  eq('UI-WA-75 focus back after the last allowed press is no escape', `${fine} 5`, `${got(r)} ${r.keys}`);
  r = await keyed('UI-WA-75 past the bound', { nativeModal: true, start: inside(1), tabs: [inside(2), body], interactive: two75 });
  eq('UI-WA-75 focus that does not come back within the bound is escaped, naming body, after a small fixed number of presses', `${onPage} 5`, `${got(r)} ${r.keys}`);
  r = await keyed('UI-WA-75 in a row', { nativeModal: true, start: inside(1), tabs: [body, body, body, inside(2), body, body, body, inside(1)], interactive: two75, noRing: [2] });
  eq('UI-WA-75 the bound is per run of presses, and an unvisited element reached after body is judged', `${JSON.stringify({ n: ['t2'], u: [], f: null })} 8`, `${got(r)} ${r.keys}`);
  r = await keyed('UI-WA-75 outside', { nativeModal: true, start: inside(1), tabs: [body, outside('body > a')], interactive: two75 });
  eq('UI-WA-75 another element outside the dialog element after body is still escaped', JSON.stringify({ n: [], u: [], f: 'body > a' }), got(r));
  r = await keyed('UI-WA-75 not modal', { nativeModal: false, start: inside(1), tabs: [inside(2), body, inside(1)], interactive: two75 });
  eq('UI-WA-75 a dialog that is no native modal is escaped on body at once', `${onPage} 2`, `${got(r)} ${r.keys}`);
  r = await keyed('UI-WA-75 closed', { nativeModal: (i) => i < 2, start: inside(1), tabs: [body, body, inside(1)], interactive: [el(1)] });
  eq('UI-WA-75 a dialog that is modal no more is escaped on body', `${onPage} 2`, `${got(r)} ${r.keys}`);
  r = await keyed('UI-WA-75 start', { nativeModal: true, start: body, tabs: [inside(1)], interactive: [el(1)] });
  eq('UI-WA-75 body at the start of the walk is still escaped, with no press', 'body 0', `${r.focusEscaped} ${r.keys}`);
  const day = native(1);
  r = await keyed('UI-WA-75 date', { nativeModal: true, start: day, tabs: [day, day, body, day], interactive: [el(1)] });
  eq('UI-WA-75 UI-WA-73 the press that comes back from body to a native control is a revisit, which ends the walk', `${fine} 4`, `${got(r)} ${r.keys}`);
  r = await keyed('UI-WA-75 cap', { nativeModal: true, start: inside(1), tabs: (i) => (i % 2 ? body : inside(10 + i)), interactive: two75 });
  eq('UI-WA-75 UI-WA-9 the presses that stay on body count towards the cap of 200', JSON.stringify({ c: 101, k: 200, f: null }), JSON.stringify({ c: r.cutOff, k: r.keys, f: r.focusEscaped }));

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
