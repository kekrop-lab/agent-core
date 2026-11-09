// tests/lib/ui-a11y-dialog-cases.cjs — the start-element rules of the dialog walk and the dialog lookup of the shared accessibility
// engine, against a scripted page (no browser): shared by tests/lib/ui-web-a11y-cases.cjs and ui-rn-a11y-cases.cjs, which pass
// the fact ids of their layer in `ids` so each case names the fact it checks. Every call is raced against a timer of its own, so
// a walk or a lookup that hangs is a named failure and not a silent end of the file.

'use strict';

const path = require('path');
const { fakePage, inside, outside, body, el } = require('./ui-a11y-fake-page.cjs');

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

  // ---- the dialog lookup (ids.dialog): found, missing, failed
  const locatorPage = (impl) => ({ locator: () => impl, async waitForTimeout() { await new Promise((resolve) => setTimeout(resolve, 1)); } });
  const visibleAt = (visible) => ({ async count() { return visible.length; }, nth: (i) => ({ async isVisible() { return visible[i]; }, async evaluate() {} }) });
  eq(`${ids.dialog} the first visible match is the dialog`, 'found', await bounded(`${ids.dialog} found`, core.tagDialog(locatorPage(visibleAt([false, true])), '#d', 'data-m', 50)));
  eq(`${ids.dialog} a valid selector with no visible match in time is missing`, 'missing', await bounded(`${ids.dialog} missing`, core.tagDialog(locatorPage(visibleAt([false])), '#d', 'data-m', 30)));
  eq(`${ids.dialog} a selector the browser rejects is failed, not missing`, 'failed', await bounded(`${ids.dialog} rejected`, core.tagDialog(locatorPage({ async count() { throw new Error('Unexpected token "#" while parsing selector "##"'); } }), '##', 'data-m', 30)));
  eq(`${ids.dialog} any other browser failure while looking is failed, not missing`, 'failed', await bounded(`${ids.dialog} closed`, core.tagDialog(locatorPage({ async count() { return 1; }, nth: () => ({ async isVisible() { throw new Error('Target page, context or browser has been closed'); } }) }), '#d', 'data-m', 30)));
}

module.exports = { dialogCases };
