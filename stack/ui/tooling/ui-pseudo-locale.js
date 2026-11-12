// ui-pseudo-locale.js — the pseudo-locale toggle of a mockup (shared `stack/ui` layer).
//
// A classic script with no dependency, no configuration, no network and no module syntax: include it
// by a script element whose src is this file, or paste its text inline. It never reads its own address,
// so both forms behave the same, from file:// and inside a Claude artifact alike.
//
// It makes every visible string about 40% longer and puts a diacritic on every ASCII letter, so a
// layout that survives it survives a long language, without a translation of the mockup and without
// translation keys. The specification of record is the layer's pseudo-locale contract (the facts
// UI-PSL-1..8); where this file and that contract differ, the contract wins.
//
//   pseudoLocale.enable() / .disable() / .toggle()   change the state (a repeat call changes nothing)
//   pseudoLocale.isEnabled()                          boolean
//   pseudoLocale.transform(text)                      the pseudo-locale form of a string, page untouched
//
// A fixed-position button toggles it; it carries data-pseudo-skip so it stays readable. An element with
// data-pseudo-skip, and everything inside it, is left alone, like script, style, template and noscript.
// Where `module` exists (Node) the same object is module.exports, so transform can be tested.
(function (root) {
  'use strict';

  var LOWER = 'abcdefghijklmnopqrstuvwxyz';
  // One precomposed code point per ASCII letter, none of them an ASCII letter, and each a letter with a
  // diacritic. The one exception is q: Unicode has no single code point for q with a diacritic, so it
  // maps to the Latin small letter q with hook tail (U+024B), which is still one non-ASCII code point.
  // The uppercase row is the uppercase of the lowercase row, so the same letter always gives the same
  // result in either case.
  var ACCENTED_LOWER = 'áḃçďéḟğĥíĵķľḿñóṕɋŕšťúṽŵẍýž';
  var ACCENTED_UPPER = ACCENTED_LOWER.toUpperCase();
  var MAP = {};
  var ACCENTED = {};
  (function build() {
    for (var k = 0; k < 26; k++) {
      MAP[LOWER.charAt(k)] = ACCENTED_LOWER.charAt(k);
      MAP[LOWER.charAt(k).toUpperCase()] = ACCENTED_UPPER.charAt(k);
      ACCENTED[ACCENTED_LOWER.charAt(k)] = true;
      ACCENTED[ACCENTED_UPPER.charAt(k)] = true;
    }
  })();

  var ATTRS = ['placeholder', 'title', 'alt', 'aria-label'];
  var SKIP_ELEMENTS = { SCRIPT: 1, STYLE: 1, TEMPLATE: 1, NOSCRIPT: 1 };
  var SKIP_ATTR = 'data-pseudo-skip';

  // ---- the string transformation ------------------------------------------------------

  function transform(text) {
    var s = String(text);
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    var lead = m[1];
    var core = m[2];
    var trail = m[3];
    if (core === '') return s;
    var accented = '';
    var letters = [];
    var cps = Array.from(core);
    for (var k = 0; k < cps.length; k++) {
      var ch = cps[k];
      if (Object.prototype.hasOwnProperty.call(MAP, ch)) {
        accented += MAP[ch];
        letters.push(MAP[ch]);
      } else {
        accented += ch;
      }
    }
    if (letters.length === 0) letters.push('é');
    // ceil(0.4 * n) in integer arithmetic, so no rounding of a binary fraction can move the length
    var pad = Math.floor((2 * cps.length + 4) / 5);
    var padding = '';
    for (var p = 0; p < pad; p++) padding += letters[p % letters.length];
    return lead + accented + padding + trail;
  }

  // ---- the page -----------------------------------------------------------------------

  var enabled = false;
  var applied = false; // the page was transformed (false while enabled before the body exists)
  var observer = null;
  var texts = new Map(); // text node -> {orig, shown}
  var attrs = new Map(); // element -> {name: {orig, shown}}
  var button = null;
  var buttonText = null;

  function hasDocument() {
    return typeof document !== 'undefined' && document && document.body;
  }

  // true when `node` lies inside the page body and under no skipped element (or is one)
  function eligible(node) {
    var n = node;
    while (n) {
      if (n.nodeType === 1) {
        if (SKIP_ELEMENTS[String(n.nodeName).toUpperCase()] === 1) return false;
        if (n.hasAttribute && n.hasAttribute(SKIP_ATTR)) return false;
        if (String(n.nodeName).toUpperCase() === 'BODY') return true;
      }
      n = n.parentNode;
    }
    return false;
  }

  function refreshText(node) {
    var rec = texts.get(node);
    if (rec && node.data === rec.shown) return; // our own write, or a node that moved
    var orig = node.data;
    var shown = transform(orig);
    if (shown === orig) { texts.delete(node); return; }
    texts.set(node, { orig: orig, shown: shown });
    node.data = shown;
  }

  function refreshAttr(el, name) {
    if (!el.hasAttribute(name)) { if (attrs.has(el)) delete attrs.get(el)[name]; return; }
    var per = attrs.get(el);
    var cur = el.getAttribute(name);
    if (per && per[name] && per[name].shown === cur) return;
    var shown = transform(cur);
    if (shown === cur) { if (per) delete per[name]; return; }
    if (!per) { per = {}; attrs.set(el, per); }
    per[name] = { orig: cur, shown: shown };
    el.setAttribute(name, shown);
  }

  function walk(node) {
    if (node.nodeType === 3) { refreshText(node); return; }
    if (node.nodeType !== 1) return;
    if (SKIP_ELEMENTS[String(node.nodeName).toUpperCase()] === 1) return;
    if (node.hasAttribute(SKIP_ATTR)) return;
    for (var k = 0; k < ATTRS.length; k++) {
      if (node.hasAttribute(ATTRS[k])) refreshAttr(node, ATTRS[k]);
    }
    var kids = Array.prototype.slice.call(node.childNodes);
    for (var c = 0; c < kids.length; c++) walk(kids[c]);
  }

  // What the mockup's own script changed while the pseudo-locale was on: whatever it wrote is the
  // new original (disable() restores that, not an earlier string), then it is transformed as well.
  function handle(records) {
    for (var r = 0; r < records.length; r++) {
      var rec = records[r];
      if (rec.type === 'characterData') {
        if (rec.target.nodeType === 3 && eligible(rec.target)) refreshText(rec.target);
      } else if (rec.type === 'attributes') {
        if (eligible(rec.target)) refreshAttr(rec.target, rec.attributeName);
      } else if (rec.type === 'childList') {
        for (var a = 0; a < rec.addedNodes.length; a++) {
          if (eligible(rec.addedNodes[a])) walk(rec.addedNodes[a]);
        }
        for (var d = 0; d < rec.removedNodes.length; d++) {
          // the batch is read after the fact, so a node that was moved is already back in the page
          if (!inBody(rec.removedNodes[d])) release(rec.removedNodes[d]);
        }
      }
    }
  }

  function inBody(node) {
    for (var n = node; n; n = n.parentNode) if (n === document.body) return true;
    return false;
  }

  // A node that left the page gives its original back and is forgotten, so a mockup that rewrites its
  // content in a timer does not grow the two maps without bound; if the mockup puts it back, it is
  // walked again as a new node.
  function release(node) {
    if (node.nodeType === 3) {
      var rec = texts.get(node);
      if (rec) { if (node.data === rec.shown) node.data = rec.orig; texts.delete(node); }
      return;
    }
    if (node.nodeType !== 1) return;
    var per = attrs.get(node);
    if (per) {
      Object.keys(per).forEach(function (name) {
        if (node.getAttribute(name) === per[name].shown) node.setAttribute(name, per[name].orig);
      });
      attrs.delete(node);
    }
    var kids = Array.prototype.slice.call(node.childNodes);
    for (var c = 0; c < kids.length; c++) release(kids[c]);
  }

  function updateButton() {
    if (!button) return;
    buttonText.data = enabled ? 'Pseudo-locale: on' : 'Pseudo-locale: off';
    button.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  }

  // Transforms the page and starts watching it. Called by enable() when the body exists, otherwise
  // when the document has loaded: a mockup may call enable() from the head to open in pseudo-locale.
  function apply() {
    if (applied || !enabled || !hasDocument()) return;
    applied = true;
    walk(document.body);
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(handle);
      observer.observe(document.body, {
        subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS,
      });
    }
  }

  function enable() {
    if (enabled) return;
    enabled = true;
    apply();
    updateButton();
  }

  function disable() {
    if (!enabled) return;
    enabled = false;
    if (applied) {
      applied = false;
      if (observer) {
        // changes made by the mockup since the last delivery still count as the originals
        handle(observer.takeRecords());
        observer.disconnect();
        observer = null;
      }
      texts.forEach(function (rec, node) { node.data = rec.orig; });
      attrs.forEach(function (per, el) {
        Object.keys(per).forEach(function (name) { el.setAttribute(name, per[name].orig); });
      });
      texts = new Map();
      attrs = new Map();
    }
    updateButton();
  }

  function ready() {
    addButton();
    apply();
  }

  function toggle() {
    if (enabled) disable(); else enable();
  }

  function addButton() {
    if (!hasDocument() || button) return;
    button = document.createElement('button');
    button.setAttribute('type', 'button');
    button.setAttribute(SKIP_ATTR, '');
    button.setAttribute('style', 'position:fixed;right:8px;bottom:8px;z-index:2147483647;padding:4px 8px;' +
      'font:12px/1.2 sans-serif;color:#000;background:#fff;border:1px solid #000;border-radius:4px;cursor:pointer');
    buttonText = document.createTextNode('');
    button.appendChild(buttonText);
    button.addEventListener('click', toggle);
    document.body.appendChild(button);
    updateButton();
  }

  var api = {
    enable: enable,
    disable: disable,
    toggle: toggle,
    isEnabled: function () { return enabled; },
    transform: transform,
  };

  root.pseudoLocale = api;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;

  if (typeof document !== 'undefined' && document) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
    else ready();
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
