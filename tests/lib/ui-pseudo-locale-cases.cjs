// tests/lib/ui-pseudo-locale-cases.cjs — the cases of tests/ui-pseudo-locale.test.sh (Task #924, facts
// UI-PSL-1..8). Runs stack/ui/tooling/ui-pseudo-locale.js (path in argv[2]) against a minimal fake DOM
// that implements exactly the surface the script uses (text nodes, elements with attributes, a
// MutationObserver with microtask delivery and takeRecords), so no browser or third-party DOM is needed.
// Prints one line per failed case and exits 1 when any failed; prints nothing and exits 0 otherwise.
'use strict';

const assert = require('assert');
const path = require('path');
const { reached } = require('./case-guard.cjs');

const failures = [];
const check = (label, fn) => {
  try { fn(); } catch (e) { failures.push(`FAIL [${label}]: ${String(e.message).split('\n')[0]}`); }
};
const checkAsync = async (label, fn) => {
  try { await fn(); } catch (e) { failures.push(`FAIL [${label}]: ${String(e.message).split('\n')[0]}`); }
};

// ---- the fake DOM ---------------------------------------------------------------------------
const observers = new Set();

function inside(node, ancestor) {
  for (let n = node; n; n = n.parentNode) if (n === ancestor) return true;
  return false;
}

function queue(rec) {
  for (const o of observers) {
    const opt = o.options;
    if (!inside(rec.target, o.target)) continue;
    if (rec.type === 'characterData' && !opt.characterData) continue;
    if (rec.type === 'childList' && !opt.childList) continue;
    if (rec.type === 'attributes' && (!opt.attributes || (opt.attributeFilter && !opt.attributeFilter.includes(rec.attributeName)))) continue;
    o.records.push(rec);
    if (!o.scheduled) {
      o.scheduled = true;
      Promise.resolve().then(() => {
        o.scheduled = false;
        if (observers.has(o) && o.records.length > 0) o.callback(o.takeRecords());
      });
    }
  }
}

class FakeMutationObserver {
  constructor(callback) { this.callback = callback; this.records = []; this.scheduled = false; }
  observe(target, options) { this.target = target; this.options = options; observers.add(this); }
  takeRecords() { const r = this.records; this.records = []; return r; }
  disconnect() { observers.delete(this); this.records = []; }
}

class FakeText {
  constructor(d) { this.nodeType = 3; this.nodeName = '#text'; this.parentNode = null; this._data = String(d); }
  get data() { return this._data; }
  set data(v) { this._data = String(v); queue({ type: 'characterData', target: this }); }
}

class FakeElement {
  constructor(name) {
    this.nodeType = 1; this.nodeName = name.toUpperCase(); this.parentNode = null;
    this.childNodes = []; this.attrs = new Map(); this.listeners = {};
  }
  setAttribute(n, v) { this.attrs.set(n, String(v)); queue({ type: 'attributes', target: this, attributeName: n }); }
  getAttribute(n) { return this.attrs.has(n) ? this.attrs.get(n) : null; }
  hasAttribute(n) { return this.attrs.has(n); }
  removeChild(c) {
    const i = this.childNodes.indexOf(c);
    if (i < 0) return c;
    this.childNodes.splice(i, 1);
    c.parentNode = null;
    queue({ type: 'childList', target: this, addedNodes: [], removedNodes: [c] });
    return c;
  }
  appendChild(c) {
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    this.childNodes.push(c);
    queue({ type: 'childList', target: this, addedNodes: [c], removedNodes: [] });
    return c;
  }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  click() { for (const f of this.listeners.click || []) f(); }
}

const el = (name, attrs, ...kids) => {
  const e = new FakeElement(name);
  for (const [k, v] of Object.entries(attrs || {})) e.attrs.set(k, v);
  for (const k of kids) e.appendChild(typeof k === 'string' ? new FakeText(k) : k);
  return e;
};

// ---- the page ---------------------------------------------------------------------------------
const html = el('html');
const body = el('body');
html.appendChild(el('head', {}, el('title', {}, 'Page title')));
html.appendChild(body);
const h1 = el('h1', {}, 'Welcome home');
const para = el('p', { title: 'Tooltip text' }, '  Spaces around  ');
const input = el('input', { placeholder: 'Your name', value: 'typed value', 'aria-label': 'Name field' });
const img = el('img', { alt: 'A cat on a sofa' });
const list = el('ul', {}, el('li', {}, 'One'), el('li', {}, 'Two'));
const script = el('script', {}, 'var a = "code";');
const style = el('style', {}, 'p { color: red }');
const template = el('template', {}, 'template text');
const noscript = el('noscript', {}, 'noscript text');
const skipped = el('div', { 'data-pseudo-skip': '', title: 'Skipped title' }, el('span', {}, 'Skip me'));
const digits = el('span', {}, '12:30');
const area = el('textarea', {}, 'Default text');
for (const n of [h1, para, input, img, list, script, style, template, noscript, skipped, digits, area]) body.appendChild(n);

globalThis.document = {
  readyState: 'complete', body, documentElement: html,
  createElement: (n) => new FakeElement(n), createTextNode: (d) => new FakeText(d),
  addEventListener() {},
};
globalThis.MutationObserver = FakeMutationObserver;

const SCRIPT = path.resolve(process.argv[2]);
const api = require(SCRIPT);
const toggleButton = body.childNodes[body.childNodes.length - 1];

// a snapshot of every string the contract cares about, plus the strings it must leave alone
const snapshot = () => JSON.stringify({
  h1: h1.childNodes[0].data, p: para.childNodes[0].data, pTitle: para.getAttribute('title'),
  placeholder: input.getAttribute('placeholder'), inputLabel: input.getAttribute('aria-label'),
  inputValue: input.getAttribute('value'), alt: img.getAttribute('alt'),
  li: list.childNodes.map((l) => l.childNodes[0].data),
  digits: digits.childNodes[0].data, area: area.childNodes[0].data, title: html.childNodes[0].childNodes[0].childNodes[0].data,
  script: script.childNodes[0].data, style: style.childNodes[0].data, template: template.childNodes[0].data,
  noscript: noscript.childNodes[0].data, skip: skipped.childNodes[0].childNodes[0].data, skipTitle: skipped.getAttribute('title'),
});
const read = () => JSON.parse(snapshot());
const cps = (s) => Array.from(s).length;
const ORIGINAL = snapshot();
const ASCII_LETTER = /[A-Za-z]/;

(async () => {
  // ---- UI-PSL-1 / UI-PSL-2: the drop-in classic script, the object and its members ----------
  check('UI-PSL-2 the global object and module.exports are the same object', () => {
    assert.strictEqual(globalThis.pseudoLocale, api);
    for (const m of ['enable', 'disable', 'toggle', 'isEnabled', 'transform']) assert.strictEqual(typeof api[m], 'function', m);
  });
  check('UI-PSL-2 the state is off after load', () => assert.strictEqual(api.isEnabled(), false));
  check('UI-PSL-1 the script needs no module syntax and no network', () => {
    const src = require('fs').readFileSync(SCRIPT, 'utf8');
    assert.ok(!/^\s*(import|export)\s/m.test(src), 'module syntax');
    assert.ok(!/https?:\/\/|fetch\(|XMLHttpRequest|document\.currentScript|import\(/.test(src.replace(/\/\/.*$/gm, '')), 'network or own address');
  });

  // ---- UI-PSL-3: one button that is itself never transformed ---------------------------------
  check('UI-PSL-3 one fixed-position button is added', () => {
    assert.strictEqual(toggleButton.nodeName, 'BUTTON');
    assert.ok(/position:\s*fixed/.test(toggleButton.getAttribute('style')));
    assert.strictEqual(body.childNodes.filter((n) => n.nodeName === 'BUTTON').length, 1);
  });

  // ---- UI-PSL-4 / UI-PSL-5: the string transformation -----------------------------------------
  check('UI-PSL-4 every ASCII letter gives one non-ASCII code point of the same case', () => {
    for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
      const lo = api.transform(ch).slice(0, 1);
      const up = api.transform(ch.toUpperCase()).slice(0, 1);
      assert.strictEqual(cps(lo), 1); assert.ok(!ASCII_LETTER.test(lo), ch);
      assert.strictEqual(lo, lo.normalize('NFC'));
      // a letter with a diacritic decomposes; q has no one-code-point form with a diacritic in Unicode
      if (ch !== 'q') assert.ok(lo.normalize('NFD').length > 1, `${ch} -> ${lo} carries no diacritic`);
      assert.strictEqual(up, lo.toUpperCase(), `uppercase of ${ch}`);
      assert.notStrictEqual(up, lo);
    }
  });
  check('UI-PSL-4 the same letter always gives the same result', () => {
    const t = api.transform('banana');
    assert.strictEqual(t[1], t[3]); assert.strictEqual(t[3], t[5]); assert.strictEqual(t[2], t[4]);
  });
  check('UI-PSL-4 digits, punctuation, whitespace and non-ASCII stay; no ASCII letter is left', () => {
    const t = api.transform('Ab1, ü-é!');
    assert.ok(!ASCII_LETTER.test(t), t);
    for (const keep of ['1', ',', ' ', 'ü', '-', 'é', '!']) assert.ok(t.includes(keep), keep);
  });
  check('UI-PSL-5 the core grows to 140 percent of its code points, rounded up', () => {
    for (let n = 1; n <= 80; n++) {
      const out = api.transform('a'.repeat(n));
      assert.strictEqual(cps(out), Math.floor((7 * n + 4) / 5), `n=${n}`);
    }
    assert.strictEqual(cps(api.transform('x'.repeat(15))), 21); // an exact multiple of 5 adds exactly 40 percent
    assert.strictEqual(cps(api.transform('\u{1F600}ab')), 3 + 2); // a code point beyond the BMP counts once
  });
  check('UI-PSL-5 leading and trailing whitespace is kept outside the grown core', () => {
    const out = api.transform('  Hi there \n');
    assert.ok(out.startsWith('  ')); assert.ok(out.endsWith(' \n'));
    assert.strictEqual(cps(out.trim()), Math.floor((7 * 'Hi there'.length + 4) / 5));
  });
  check('UI-PSL-5 an empty core is returned unchanged', () => {
    for (const s of ['', ' ', ' \n\t ']) assert.strictEqual(api.transform(s), s);
  });
  check('UI-PSL-5 the padding is taken cyclically from the accented letters of the core, e-acute without any', () => {
    assert.strictEqual(api.transform('12:30'), '12:30éé');
    const t = api.transform('abcde'); // 5 -> padding of 2, letters a b
    assert.strictEqual(t.slice(5), t.slice(0, 2));
    assert.strictEqual(api.transform('AB').length, 3); // padding of 1: the first accented letter, in capitals
    assert.strictEqual(api.transform('AB')[2], api.transform('AB')[0]);
  });

  // ---- UI-PSL-6: what is transformed and what is not ------------------------------------------
  api.enable();
  await Promise.resolve();
  const on = read();
  const orig = JSON.parse(ORIGINAL);
  check('UI-PSL-2 enable() turns the state on', () => assert.strictEqual(api.isEnabled(), true));
  check('UI-PSL-6 text nodes lengthen by at least 40 percent', () => {
    for (const [k, v] of [['h1', orig.h1], ['p', orig.p.trim()], ['li', null]]) {
      if (k === 'li') { on.li.forEach((s, i) => assert.ok(cps(s) >= cps(orig.li[i]) * 1.4 - 1e-9)); continue; }
      const got = k === 'p' ? on.p.trim() : on[k];
      assert.ok(cps(got) >= cps(v) * 1.4 - 1e-9, `${k}: ${got}`);
      assert.ok(!ASCII_LETTER.test(got), `${k} still has an ASCII letter: ${got}`);
    }
    assert.ok(on.p.startsWith('  ') && on.p.endsWith('  '));
  });
  check('UI-PSL-6 placeholder, title, alt and aria-label are transformed', () => {
    for (const k of ['pTitle', 'placeholder', 'inputLabel', 'alt']) assert.notStrictEqual(on[k], orig[k], k);
  });
  check('UI-PSL-6 the default text of a textarea is transformed (a typed value is not that text)', () => {
    assert.strictEqual(on.area, api.transform('Default text'));
  });
  check('UI-PSL-6 script, style, template, noscript, a data-pseudo-skip subtree, field values and the page title are untouched', () => {
    for (const k of ['script', 'style', 'template', 'noscript', 'skip', 'skipTitle', 'inputValue', 'title']) assert.strictEqual(on[k], orig[k], k);
  });
  check('UI-PSL-3 the button is excluded from the transformation and stays readable', () => {
    assert.ok(toggleButton.hasAttribute('data-pseudo-skip'));
    assert.ok(/^[\x20-\x7e]+$/.test(toggleButton.childNodes[0].data), toggleButton.childNodes[0].data);
  });
  check('UI-PSL-7 enable() twice never lengthens a string twice', () => {
    const before = snapshot();
    api.enable();
    assert.strictEqual(snapshot(), before);
  });
  await Promise.resolve();

  // ---- UI-PSL-8: text that appears or changes while enabled ------------------------------------
  h1.childNodes[0].data = 'Brand new heading';
  const added = el('li', { title: 'Added tooltip' }, 'Added row');
  list.appendChild(added);
  input.setAttribute('placeholder', 'Search anything');
  await Promise.resolve(); await Promise.resolve();
  check('UI-PSL-8 a rewritten text node, an added subtree and a rewritten attribute are transformed', () => {
    assert.strictEqual(h1.childNodes[0].data, api.transform('Brand new heading'));
    assert.strictEqual(added.childNodes[0].data, api.transform('Added row'));
    assert.strictEqual(added.getAttribute('title'), api.transform('Added tooltip'));
    assert.strictEqual(input.getAttribute('placeholder'), api.transform('Search anything'));
  });
  const heading2 = h1.childNodes[0].data;
  await Promise.resolve();
  check('UI-PSL-8 the transformation does not feed on its own writes', () => assert.strictEqual(h1.childNodes[0].data, heading2));

  // an addition inside a data-pseudo-skip subtree, a node moved inside the page, a node that leaves it
  skipped.appendChild(el('span', { title: 'Late skipped title' }, 'Late skipped'));
  const other = el('div');
  body.appendChild(other);
  const movedText = added.childNodes[0].data;
  other.appendChild(added);
  const doomed = el('p', { title: 'Doomed tip' }, 'Doomed text');
  body.appendChild(doomed);
  await Promise.resolve(); await Promise.resolve();
  check('UI-PSL-6 UI-PSL-8 a node added inside a data-pseudo-skip subtree is left alone', () => {
    const late = skipped.childNodes[1];
    assert.strictEqual(late.childNodes[0].data, 'Late skipped');
    assert.strictEqual(late.getAttribute('title'), 'Late skipped title');
  });
  check('UI-PSL-7 a node moved inside the page keeps its single transformation', () => {
    assert.strictEqual(added.childNodes[0].data, movedText);
    assert.strictEqual(added.childNodes[0].data, api.transform('Added row'));
  });
  check('UI-PSL-8 a node added while enabled is transformed', () => {
    assert.strictEqual(doomed.childNodes[0].data, api.transform('Doomed text'));
  });
  body.removeChild(doomed);
  await Promise.resolve(); await Promise.resolve();
  check('UI-PSL-7 a node that left the page is released with its original, so nothing is held for it', () => {
    assert.strictEqual(doomed.childNodes[0].data, 'Doomed text');
    assert.strictEqual(doomed.getAttribute('title'), 'Doomed tip');
  });
  body.appendChild(doomed);
  await Promise.resolve(); await Promise.resolve();
  check('UI-PSL-8 a node put back into the page is transformed again, once', () => {
    assert.strictEqual(doomed.childNodes[0].data, api.transform('Doomed text'));
  });
  body.removeChild(doomed);
  body.removeChild(other);

  // ---- UI-PSL-7: disable() restores the exact originals -----------------------------------------
  api.disable();
  check('UI-PSL-2 disable() turns the state off', () => assert.strictEqual(api.isEnabled(), false));
  check('UI-PSL-7 UI-PSL-8 disable() restores the original and the string the mockup script wrote, not an earlier one', () => {
    const off = read();
    assert.strictEqual(off.h1, 'Brand new heading');
    assert.strictEqual(off.placeholder, 'Search anything');
    assert.strictEqual(added.childNodes[0].data, 'Added row');
    assert.strictEqual(added.getAttribute('title'), 'Added tooltip');
    assert.deepStrictEqual(off.li.slice(0, 2), orig.li);
    for (const k of Object.keys(orig)) if (!['h1', 'placeholder', 'li'].includes(k)) assert.strictEqual(off[k], orig[k], k);
  });
  check('UI-PSL-2 disable() on a disabled page changes nothing', () => {
    const before = snapshot();
    api.disable();
    assert.strictEqual(snapshot(), before);
  });

  // a change made by the mockup and not yet delivered to the observer when disable() runs
  api.enable();
  h1.childNodes[0].data = 'Written just before disable';
  api.disable();
  await Promise.resolve(); await Promise.resolve();
  check('UI-PSL-8 a change not yet delivered when disable() runs is the string that is restored', () => {
    assert.strictEqual(h1.childNodes[0].data, 'Written just before disable');
  });
  h1.childNodes[0].data = 'Welcome home';
  input.setAttribute('placeholder', 'Your name');

  // many rounds leave the page as it started
  const start = snapshot();
  check('UI-PSL-7 the page equals its start after a rebuild of the originals', () => assert.strictEqual(start, ORIGINAL));
  for (let r = 0; r < 4; r++) { api.enable(); await Promise.resolve(); api.disable(); await Promise.resolve(); }
  check('UI-PSL-7 any number of enable() and disable() rounds leave the page as it started', () => assert.strictEqual(snapshot(), ORIGINAL));

  // ---- the button toggles -------------------------------------------------------------------------
  toggleButton.click();
  check('UI-PSL-3 clicking the button switches the pseudo-locale on', () => {
    assert.strictEqual(api.isEnabled(), true);
    assert.notStrictEqual(read().h1, orig.h1);
  });
  toggleButton.click();
  check('UI-PSL-3 clicking it again switches it off and restores the page', () => {
    assert.strictEqual(api.isEnabled(), false);
    assert.strictEqual(snapshot(), ORIGINAL);
  });
  api.toggle(); api.toggle();
  check('UI-PSL-2 toggle() twice is a round trip', () => assert.strictEqual(snapshot(), ORIGINAL));

  // ---- enable() before the document has a body (a script in the head) -----------------------------
  // A fresh instance of the script is loaded into a document that is still loading.
  const loadLate = () => {
    delete require.cache[require.resolve(SCRIPT)];
    const listeners = [];
    const page = el('html');
    const doc = {
      readyState: 'loading', body: null, documentElement: page,
      createElement: (nm) => new FakeElement(nm), createTextNode: (d) => new FakeText(d),
      addEventListener: (t, f) => listeners.push([t, f]),
    };
    globalThis.document = doc;
    const inst = require(SCRIPT);
    const finishLoading = () => {
      doc.body = el('body', {}, el('p', { title: 'Late tip' }, 'Hello world'));
      page.appendChild(doc.body);
      doc.readyState = 'interactive';
      for (const [t, f] of listeners) if (t === 'DOMContentLoaded') f();
    };
    return { inst, doc, finishLoading };
  };
  {
    const { inst, doc, finishLoading } = loadLate();
    inst.enable();
    check('UI-PSL-2 enable() before the body exists keeps the state truthful', () => assert.strictEqual(inst.isEnabled(), true));
    finishLoading();
    await Promise.resolve();
    const p = doc.body.childNodes[0];
    check('UI-PSL-6 enable() before the body exists transforms the page once it has loaded', () => {
      assert.strictEqual(p.childNodes[0].data, inst.transform('Hello world'));
      assert.strictEqual(p.getAttribute('title'), inst.transform('Late tip'));
      assert.strictEqual(doc.body.childNodes.filter((c) => c.nodeName === 'BUTTON').length, 1);
    });
    inst.toggle();
    check('UI-PSL-7 disable() after a deferred enable() restores the page', () => {
      assert.strictEqual(inst.isEnabled(), false);
      assert.strictEqual(p.childNodes[0].data, 'Hello world');
      assert.strictEqual(p.getAttribute('title'), 'Late tip');
    });
  }
  {
    const { inst, doc, finishLoading } = loadLate();
    inst.enable();
    inst.disable();
    finishLoading();
    await Promise.resolve();
    check('UI-PSL-2 enable() then disable() before the body exists leaves the page untouched', () => {
      assert.strictEqual(inst.isEnabled(), false);
      assert.strictEqual(doc.body.childNodes[0].childNodes[0].data, 'Hello world');
    });
  }

  if (failures.length > 0) {
    process.stdout.write(failures.join('\n') + '\n');
    process.exitCode = 1;
  }
  reached();
})();
