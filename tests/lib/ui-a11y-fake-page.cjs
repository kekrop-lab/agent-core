// tests/lib/ui-a11y-fake-page.cjs — a scripted stand-in for the Playwright page, for the cases of the keyboard walk and of the
// dialog lookup of the shared accessibility engine, stack/ui/tooling/ui-a11y-core.cjs, that need no browser. It answers only what the
// walk asks of a page: the in-page agent calls (told apart by the text of the function sent), the keyboard, and screenshots, which
// are 1x1 PNGs that differ between focused and blurred exactly when the
// focused element has a focus ring. Not a model of a browser: the real one is tests/ui-*-a11y-browser.test.sh.

'use strict';

const png = require('../../stack/ui/tooling/ui-png.cjs');

const shot = (v) => png.encodeRgba(1, 1, Buffer.from([v, v, v, 255]));

// opts.start: the snapshot of the focus when the walk begins; opts.tabs: the snapshot each Tab press lands on, in order (the
// last one repeats); opts.interactive: the answer of interactive(); opts.noRing: the ids of elements with no focus ring;
// opts.modal: the answer of modalStory(); opts.rootStops: the answer of rootStops(); opts.guards: the ids that pass focus on.
function fakePage(opts) {
  let tabIndex = 0;
  let current = opts.start;
  let blurred = false;
  let focusId = current.id;
  const presses = [];
  const setCurrent = (snap) => { current = snap; focusId = snap.id; };
  return {
    presses,
    async evaluate(fn, arg) {
      if (fn.name === 'installAgent') return undefined;
      const text = String(fn);
      if (text.includes('requestAnimationFrame') || text.includes('reset()')) return undefined;
      if (text.includes('modalStory()')) return opts.modal === true;
      if (text.includes('rootStops()')) return opts.rootStops || [];
      if (text.includes('guards(')) return arg.filter((id) => (opts.guards || []).includes(id));
      if (text.includes('interactive()')) return opts.interactive;
      if (text.includes('snapshot()')) return current;
      if (text.includes('blur()')) { blurred = true; return undefined; }
      if (text.includes('refocus')) { blurred = false; focusId = arg; return undefined; }
      throw new Error(`the fake page does not know ${text}`);
    },
    keyboard: {
      async press(key) {
        presses.push(key);
        if (key === 'Tab') {
          const tabs = typeof opts.tabs === 'function' ? opts.tabs(tabIndex) : opts.tabs[Math.min(tabIndex, opts.tabs.length - 1)];
          tabIndex++;
          setCurrent(tabs);
        }
      },
    },
    async screenshot() {
      if (blurred) return shot(0);
      return shot((opts.noRing || []).includes(focusId) ? 0 : 255);
    },
  };
}

const inside = (id) => ({ kind: 'inside', id, target: `t${id}`, box: { x: 20, y: 20, width: 40, height: 20 } });
const outside = (target, id) => ({ kind: 'outside', target, id });
const body = { kind: 'body', target: 'body' };
const el = (id) => ({ id, target: `t${id}`, group: null });
// Focus in the modal of a story outside the judged area, and an element with tabindex="0".
const inModal = (id) => ({ kind: 'modal', id });
const stop = (id) => Object.assign(el(id), { stop: true });

module.exports = { fakePage, inside, outside, body, el, inModal, stop };
