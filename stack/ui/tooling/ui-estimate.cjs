#!/usr/bin/env node
// ui-estimate.cjs — the palette impact estimate of a mockup in the shared `stack/ui` layer.
//
// Owns: reading the `data-ds` / `data-ds-change` tags of one mockup folder (every `*.html` under it),
// comparing them with the palette, and the report in two forms: reused / extended / new / untagged.
// The specification of record is the layer's mockup and estimate contract (the facts UI-MCK-5..7 and
// UI-EST-1..13, 32..37); where this file and that contract differ, the contract wins.
//
// Deliberately NOT here: the palette format and the palette reader (ui-entities.cjs finds the passports and
// ui-linkage.cjs reads the palette from them; this file requires that reader, so there is exactly one place
// that knows what a passport is), any
// judgement of the mockup's quality (UI-EST-13), execution of the mockup, and any write.
//
// Node core only (no third-party dependency), no build step; reads only the working tree.
//   node ui-estimate.cjs <mockup> [--json] [--allow-untagged] [--root <dir>]
// Exit: 0 the report was printed; 1 findings (MALFORMED / EMPTY / BADTAG / STALE lines and, unless
// --allow-untagged is given, UNTAGGED lines; no report); 2 usage error (a directory of the old layout under
// the root included, UI-EST-2). --allow-untagged keeps the
// untagged elements as entries of the report (exit 0) instead of findings.
//
// The HTML reader is a tokenizer written after the HTML tokenization rules, not a regex over the file,
// because a tag must be neither hidden nor faked: markup inside a comment, a raw-text element, an
// attribute values or a template is not a tag, and a tag the browser would see must be seen. Known
// limits, stated rather than hidden (the fact UI-EST-21): elements are not matched by the full
// tree-construction algorithm (a fixed table of implied end tags and scope barriers stands in for it),
// and the `font` start tag that breaks out of SVG/MathML content in a browser is not modelled.

'use strict';

const fs = require('fs');
const path = require('path');
const linkage = require('./ui-linkage.cjs');
const entities = require('./ui-entities.cjs');
const uiRoot = require('./ui-root.cjs');

const { cmp, UsageError } = linkage;
const ID_RE = /^DS-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

// ---------------------------------------------------------------------------
// HTML tokenizer
// ---------------------------------------------------------------------------

const isWs = (c) => c === ' ' || c === '\n' || c === '\t' || c === '\f' || c === '\r';
const isAsciiLetter = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

// Character references in an attribute value, so the value read is the value the browser holds
// (`data-ds="DS-&#66;UTTON"` is DS-BUTTON). Only the numeric forms and the five basic names; a name
// not listed stays as written, which makes the value fail the ID pattern loudly instead of being guessed.
function decodeEntities(s) {
  if (!s.includes('&')) return s;
  return s.replace(/&(?:#([0-9]+)|#[xX]([0-9a-fA-F]+)|([A-Za-z]+));/g, (whole, dec, hex, name) => {
    if (name !== undefined) return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : whole;
    const cp = dec !== undefined ? parseInt(dec, 10) : parseInt(hex, 16);
    return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '�';
  });
}

// Content of these elements is text, never markup. title and textarea are character-data elements that
// still end only at their own end tag. `plaintext` swallows the rest of the file.
const RAW_TEXT = new Set(['style', 'xmp', 'iframe', 'noembed', 'noframes', 'textarea', 'title']);
// A start tag that ends SVG/MathML content and returns to HTML.
const FOREIGN_BREAKOUT = new Set(['b', 'big', 'blockquote', 'body', 'br', 'center', 'code', 'dd', 'div', 'dl', 'dt',
  'em', 'embed', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'hr', 'i', 'img', 'li', 'listing', 'menu', 'meta',
  'nobr', 'ol', 'p', 'pre', 'ruby', 's', 'small', 'span', 'strong', 'strike', 'sub', 'sup', 'table', 'tt', 'u',
  'ul', 'var']);

// The end of the content of a <script>, following the script data states of the HTML tokenizer: an
// opening `<!--` makes the next `</script>` end only the inner `<script>` of an escaped pair, so a
// "closing" tag inside `<!-- <script> ... </script> -->` does not end the element and what follows is
// still script text, not markup. Returns the index of the `<` of the real end tag, or text.length.
function scriptEnd(text, from) {
  const n = text.length;
  let state = 'data';
  let i = from;
  const endTagAt = (at, name) => {
    if (text.slice(at + 2, at + 2 + name.length).toLowerCase() !== name) return false;
    const c = text[at + 2 + name.length];
    return c === undefined || isWs(c) || c === '/' || c === '>';
  };
  while (i < n) {
    const c = text[i];
    if (state === 'data') {
      if (c === '<') {
        if (text[i + 1] === '/' && endTagAt(i, 'script')) return i;
        if (text.startsWith('<!--', i)) {
          i += 4;
          while (text[i] === '-') i++;
          state = text[i] === '>' ? 'data' : 'escaped';
          if (text[i] === '>') i++;
          continue;
        }
      }
      i++;
    } else if (state === 'escaped') {
      if (text.startsWith('-->', i)) { state = 'data'; i += 3; continue; }
      if (c === '<') {
        if (text[i + 1] === '/' && endTagAt(i, 'script')) return i;
        // `<script` + delimiter enters the double escaped state
        if (text.slice(i + 1, i + 7).toLowerCase() === 'script') {
          const d = text[i + 7];
          if (d === undefined || isWs(d) || d === '/' || d === '>') { state = 'double'; i += 7; continue; }
        }
      }
      i++;
    } else {
      if (text.startsWith('-->', i)) { state = 'data'; i += 3; continue; }
      if (c === '<' && text[i + 1] === '/' && endTagAt(i, 'script')) { state = 'escaped'; i += 8; continue; }
      i++;
    }
  }
  return n;
}

// One tag starting at `at` (the `<`); `nameAt` is the index of its first name character. Returns
// {name, attrs: Map name -> decoded value (the first occurrence wins, as in a browser), selfClosing,
// end} or null when the file ends inside the tag (the browser drops such a tag too).
function readTag(text, at, nameAt) {
  const n = text.length;
  let i = nameAt;
  while (i < n && !isWs(text[i]) && text[i] !== '/' && text[i] !== '>') i++;
  const name = text.slice(nameAt, i).toLowerCase();
  const attrs = new Map();
  let selfClosing = false;
  for (;;) {
    while (i < n && isWs(text[i])) i++;
    if (i >= n) return null;
    const c = text[i];
    if (c === '>') { i++; break; }
    if (c === '/') {
      if (text[i + 1] === '>') { selfClosing = true; i += 2; break; }
      i++;
      continue;
    }
    // an attribute name; a leading "=" belongs to the name, as in the HTML tokenizer
    const start = i;
    i++;
    while (i < n && !isWs(text[i]) && text[i] !== '/' && text[i] !== '>' && text[i] !== '=') i++;
    const attr = text.slice(start, i).toLowerCase();
    while (i < n && isWs(text[i])) i++;
    let value = '';
    if (text[i] === '=') {
      i++;
      while (i < n && isWs(text[i])) i++;
      const q = text[i];
      if (q === '"' || q === "'") {
        const close = text.indexOf(q, i + 1);
        if (close < 0) return null;
        value = text.slice(i + 1, close);
        i = close + 1;
      } else {
        const vs = i;
        while (i < n && !isWs(text[i]) && text[i] !== '>') i++;
        value = text.slice(vs, i);
      }
    }
    if (!attrs.has(attr)) attrs.set(attr, decodeEntities(value));
  }
  return { name, attrs, selfClosing, end: i };
}

// Calls onStart({name, attrs, selfClosing, line, foreign}) and onEnd({name}) for every tag the browser
// would see as markup, in document order. `foreign` is true for an element of SVG or MathML content
// (the `svg` and `math` start tags included): such an element is never an untagged candidate and a
// self-closing one closes at once.
//
// The foreign content is tracked on a stack `ctx` of the open SVG/MathML elements and of <template>
// markers. The reader is in HTML mode when the stack is empty or its top is a template marker or an
// integration point (foreignObject, desc, title of svg; annotation-xml with an HTML encoding and the
// MathML text elements of math): there a start tag is HTML, with raw-text content. Otherwise it is in
// foreign mode: a tag of FOREIGN_BREAKOUT leaves the foreign content, any other tag is a foreign
// element, and a <![CDATA[ section is text.
//
// The content of a <template> is not markup (its outermost tags are reported, nothing nested). Nested
// templates are counted, and foreign content opened inside one is discarded with the template, so an
// <svg> icon in a template changes nothing about the rest of the file.
const HTML_IP_ENCODINGS = new Set(['text/html', 'application/xhtml+xml']);
const MATH_TEXT_IP = new Set(['mi', 'mo', 'mn', 'ms', 'mtext']);

function isIntegrationPoint(name, ns, attrs) {
  if (ns === 'svg') return name === 'foreignobject' || name === 'desc' || name === 'title';
  if (ns === 'math' && MATH_TEXT_IP.has(name)) return true;
  return name === 'annotation-xml' && HTML_IP_ENCODINGS.has((attrs.get('encoding') || '').toLowerCase());
}

function scan(rawText, onStart, onEnd) {
  const text = rawText.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const n = text.length;
  let i = 0;
  let line = 1;
  let linePos = 0;
  const lineAt = (pos) => {
    for (let k = text.indexOf('\n', linePos); k >= 0 && k < pos; k = text.indexOf('\n', linePos)) { line++; linePos = k + 1; }
    return line;
  };
  const ctx = []; // {tpl: true} | {name, ns, ip}
  let templates = 0;
  const topOf = () => ctx[ctx.length - 1];
  const htmlMode = () => ctx.length === 0 || topOf().tpl === true || topOf().ip === true;
  // Every end is reported with the nesting node it concerns (UI-EST-23): an element of foreign content
  // is closed by identity, never by a lookup of its name, so the two stacks cannot disagree.
  // `foreignMiss` marks an HTML end tag read inside foreign content with no open foreign match (UI-EST-24):
  // the consumer answers with the foreign nodes its search closed, or null when it ignored the tag.
  // `guard` marks the end tag of an open element looked up by name: the consumer answers false when it
  // refused to close it because an HTML element is open inside it (UI-EST-17, UI-EST-30), and it stays on `ctx`.
  const emitEnd = (name, node, foreignMiss, guard) => (templates === 0
    ? onEnd({ name, node: node || null, foreignMiss: foreignMiss === true, guard: guard === true })
    : null);

  // The foreign elements a break-out ends (UI-EST-16, UI-EST-22), popped up to the nearest integration
  // point or template marker. The nesting is told one end per element: it holds them too, and it must
  // not look them up by name (a foreign `link` or `html` is no HTML element of that name).
  const leaveForeign = () => {
    while (!htmlMode()) {
      emitEnd('', ctx.pop().node);
    }
  };

  const endTag = (name) => {
    // a stray </p> or </br> breaks out of foreign content, then is read as HTML (UI-EST-22)
    if (!htmlMode() && (name === 'p' || name === 'br')) leaveForeign();
    if (!htmlMode()) {
      for (let k = ctx.length - 1; k >= 0 && !ctx[k].tpl; k--) {
        if (ctx[k].name === name) {
          // the lookup stops at the nearest open HTML element (UI-EST-30): the match is then not closed. An
          // integration point is left open and the tag ignored (UI-EST-17); any other foreign element goes on
          // to the search among the HTML elements below
          if (emitEnd(name, ctx[k].node, false, true) !== false) { ctx.length = k; return; }
          if (ctx[k].ip) return;
          break;
        }
      }
      if (name !== 'template') {
        // no open foreign match: the tag is looked up among the open HTML elements (UI-EST-24); the
        // foreign elements the nesting closes on the way leave the foreign stack too, else it is ignored (UI-EST-25)
        const closed = emitEnd(name, null, true);
        if (closed && closed.length > 0) {
          const gone = new Set(closed);
          while (ctx.length > 0 && gone.has(topOf().node)) ctx.pop();
        }
        return;
      }
    } else if (ctx.length > 0 && topOf().ip === true && topOf().name === name) {
      if (emitEnd(name, topOf().node, false, true) !== false) ctx.pop();
      return;
    }
    if (name === 'template') {
      if (templates > 0) {
        while (ctx.pop().tpl !== true) { /* foreign content opened in the template goes with it */ }
        templates--;
      }
      emitEnd(name);
      return;
    }
    // an HTML end tag; the name of an open foreign element is not its business (`</svg>` inside a
    // foreignObject closes nothing)
    if (!ctx.some((e) => e.name === name)) emitEnd(name);
  };

  while (i < n) {
    const lt = text.indexOf('<', i);
    if (lt < 0) break;
    i = lt;
    const next = text[i + 1] || '';
    if (text.startsWith('<!--', i)) {
      let j = i + 4;
      if (text[j] === '>') j++;
      else if (text.startsWith('->', j)) j += 2;
      else {
        const a = text.indexOf('-->', j);
        const b = text.indexOf('--!>', j);
        if (a < 0 && b < 0) j = n;
        else if (b < 0 || (a >= 0 && a < b)) j = a + 3;
        else j = b + 4;
      }
      i = j;
    } else if (next === '!' || next === '?') {
      if (!htmlMode() && text.startsWith('<![CDATA[', i)) {
        const e = text.indexOf(']]>', i + 9);
        i = e < 0 ? n : e + 3;
      } else {
        const e = text.indexOf('>', i + 2);
        i = e < 0 ? n : e + 1;
      }
    } else if (next === '/') {
      if (isAsciiLetter(text[i + 2] || '')) {
        const tag = readTag(text, i, i + 2);
        if (tag === null) { i = n; break; }
        endTag(tag.name);
        i = tag.end;
      } else if (text[i + 2] === '>') {
        i += 3;
      } else {
        const e = text.indexOf('>', i + 2);
        i = e < 0 ? n : e + 1;
      }
    } else if (isAsciiLetter(next)) {
      const startAt = i;
      const tag = readTag(text, i, i + 1);
      if (tag === null) { i = n; break; }
      i = tag.end;
      const name = tag.name;
      if (!htmlMode() && FOREIGN_BREAKOUT.has(name)) {
        leaveForeign();
      }
      // reports the start tag; returns the nesting node of a foreign element (null in a template)
      const report = (foreign, ns) => {
        if (templates !== 0) return null;
        return onStart({ name, attrs: tag.attrs, selfClosing: tag.selfClosing, line: lineAt(startAt), foreign, ns, ip: foreign && isIntegrationPoint(name, ns, tag.attrs) });
      };
      if (!htmlMode()) {
        // an element of SVG or MathML content
        const ns = topOf().ns;
        const node = report(true, ns);
        if (!tag.selfClosing) {
          const ip = isIntegrationPoint(name, ns, tag.attrs);
          ctx.push({ name, ns, ip, node, text: ip && ns === 'math' && MATH_TEXT_IP.has(name) });
        }
      } else if (name === 'svg' || name === 'math') {
        const node = report(true, name);
        if (!tag.selfClosing) ctx.push({ name, ns: name, ip: false, node });
      } else if (ctx.length > 0 && topOf().text === true && (name === 'mglyph' || name === 'malignmark')) {
        const node = report(true, 'math');
        if (!tag.selfClosing) ctx.push({ name, ns: 'math', ip: false, node });
      } else if (name === 'template') {
        report(false);
        templates++;
        ctx.push({ tpl: true });
      } else {
        report(false);
        // raw text content: skipped, never read as markup (a self-closing slash does not change that in HTML)
        if (name === 'script') {
          i = scriptEnd(text, i);
        } else if (name === 'plaintext') {
          i = n;
        } else if (RAW_TEXT.has(name)) {
          const re = new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, 'gi');
          re.lastIndex = i;
          const m = re.exec(text);
          i = m ? m.index : n;
        }
      }
    } else {
      i++;
    }
  }
}

// ---------------------------------------------------------------------------
// Element nesting (enough of it to answer "is this inside a tagged element")
// ---------------------------------------------------------------------------

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const BARRIER = new Set(['applet', 'caption', 'html', 'marquee', 'object', 'table', 'td', 'template', 'th']);
// The HTML special elements the reader can meet (UI-EST-27), and the end tag names that keep the plain
// search of UI-EST-20 because the HTML spec gives them steps of their own (UI-EST-28).
const SPECIAL = new Set(['address', 'applet', 'area', 'article', 'aside', 'base', 'basefont', 'bgsound', 'blockquote', 'body',
  'br', 'button', 'caption', 'center', 'col', 'colgroup', 'dd', 'details', 'dir', 'div', 'dl', 'dt', 'embed', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', 'frame', 'frameset', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header',
  'hgroup', 'hr', 'html', 'iframe', 'img', 'input', 'keygen', 'li', 'link', 'listing', 'main', 'marquee', 'menu', 'meta',
  'nav', 'noembed', 'noframes', 'noscript', 'object', 'ol', 'p', 'param', 'plaintext', 'pre', 'script', 'search', 'section',
  'select', 'source', 'style', 'summary', 'table', 'tbody', 'td', 'template', 'textarea', 'tfoot', 'th', 'thead', 'title',
  'tr', 'track', 'ul', 'wbr', 'xmp']);
const OWN_STEPS = new Set(['a', 'b', 'big', 'code', 'em', 'font', 'i', 'nobr', 's', 'small', 'strike', 'strong', 'tt', 'u',
  'body', 'html', 'form', 'p', 'br', 'li', 'dd', 'dt', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'applet', 'marquee', 'object',
  'template', 'address', 'article', 'aside', 'blockquote', 'button', 'center', 'details', 'dialog', 'dir', 'div', 'dl',
  'fieldset', 'figcaption', 'figure', 'footer', 'header', 'hgroup', 'listing', 'main', 'menu', 'nav', 'ol', 'pre', 'search',
  'section', 'summary', 'ul']);
const P_CLOSERS = new Set(['address', 'article', 'aside', 'blockquote', 'center', 'details', 'dialog', 'dir', 'div', 'dl',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr',
  'main', 'menu', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'ul', 'li', 'dd', 'dt', 'listing', 'xmp']);
// start tag -> [elements it closes when open, extra scope barriers]. An element is looked for from the
// top of the stack down to the nearest barrier, so `<li>` in a nested list closes nothing of the outer one.
const IMPLIED = {
  li: [['li'], ['ul', 'ol']],
  dt: [['dt', 'dd'], ['dl']],
  dd: [['dt', 'dd'], ['dl']],
  option: [['option'], ['select', 'datalist']],
  optgroup: [['option', 'optgroup'], ['select']],
  tr: [['tr'], [], ['td', 'th']],
  td: [['td', 'th'], ['tr']],
  th: [['td', 'th'], ['tr']],
  thead: [['tr', 'thead', 'tbody', 'tfoot'], [], ['td', 'th']],
  tbody: [['tr', 'thead', 'tbody', 'tfoot'], [], ['td', 'th']],
  tfoot: [['tr', 'thead', 'tbody', 'tfoot'], [], ['td', 'th']],
};
for (const h of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) IMPLIED[h] = [['p'], ['button']];
for (const c of P_CLOSERS) if (!IMPLIED[c]) IMPLIED[c] = [['p'], ['button']];

const TABLE_PARTS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption']);
const CANDIDATES = new Set(['a', 'button', 'input', 'select', 'textarea', 'img', 'table', 'dialog', 'nav', 'form', 'ul', 'ol']);

class Nesting {
  constructor() {
    this.stack = []; // {name, tagged}
    this.taggedOpen = 0;
  }

  popTo(index) {
    while (this.stack.length > index) {
      if (this.stack.pop().tagged) this.taggedOpen--;
    }
  }

  // index of the nearest open HTML element among `targets`, not looking past a barrier; -1 when none.
  // A foreign element ends the search too: HTML never reaches across an integration point (UI-EST-20),
  // and a foreign element of an HTML name is neither a target nor a barrier (UI-EST-23).
  find(targets, extraBarriers, crossable) {
    for (let k = this.stack.length - 1; k >= 0; k--) {
      if (this.stack[k].ns) return -1;
      const nm = this.stack[k].name;
      if (targets.includes(nm)) return k;
      if ((BARRIER.has(nm) && !crossable.includes(nm)) || extraBarriers.includes(nm)) return -1;
    }
    return -1;
  }

  // The implied end tags a start tag brings, applied BEFORE the new element is judged: a tagged
  // paragraph that a following list start closes does not cover that list.
  closeImplied(name) {
    const rule = IMPLIED[name];
    if (rule) {
      // a row start also ends the open cell of the previous row, so cells are crossable for the row rules
      const k = this.find(rule[0], rule[1], rule[2] || []);
      if (k >= 0) this.popTo(k);
    }
  }

  // Returns the node of an element that stays open (the caller keeps it for closeNode), else null.
  open(name, tagged, foreign, selfClosing, ns, ip) {
    // a foreign element is void only by its own self-closing slash, whatever its name (UI-EST-15)
    if (foreign ? selfClosing : VOID.has(name)) return null;
    const node = { name, tagged, ns: foreign ? ns : null, ip: foreign && ip === true };
    this.stack.push(node);
    if (tagged) this.taggedOpen++;
    return node;
  }

  // Closes `node` and everything inside it; nothing when it is no longer open (an element is closed
  // once, by whichever end reaches it first).
  closeNode(node) {
    const k = this.stack.lastIndexOf(node);
    if (k >= 0) this.popTo(k);
  }

  // True when an HTML element is open inside `node` (UI-EST-17); foreign elements inside do not count.
  htmlOpenInside(node) {
    for (let k = this.stack.length - 1; k >= 0 && this.stack[k] !== node; k--) {
      if (!this.stack[k].ns) return true;
    }
    return false;
  }

  // An HTML end tag. With `inForeign` (the tag was read inside svg or math content, UI-EST-24) the search
  // passes the open foreign elements and stops at an integration point; otherwise any foreign element
  // ends it (UI-EST-20). Returns the foreign nodes it closed (empty when none, or nothing matched).
  end(name, inForeign) {
    if (name === 'html' || name === 'body') return []; // content after them is still in the page
    // `</div>` cannot reach out of a table cell, but `</table>` and `</tr>` close the cells they hold
    const crossable = TABLE_PARTS.has(name) ? ['td', 'th', 'caption'] : [];
    for (let k = this.stack.length - 1; k >= 0; k--) {
      const el = this.stack[k];
      if (el.ns) {
        if (inForeign && !el.ip) {
          // a MathML annotation-xml that is no integration point is special and a scope marker: it ends the
          // search for every name but the table parts, whose scope has no such marker (UI-EST-31)
          if (el.name === 'annotation-xml' && el.ns === 'math' && !TABLE_PARTS.has(name)) return [];
          continue;
        }
        return [];
      }
      if (el.name === name) {
        const closed = this.stack.slice(k).filter((e) => e.ns);
        this.popTo(k);
        return closed;
      }
      if (BARRIER.has(el.name) && !crossable.includes(el.name)) return [];
      // "any other end tag" stops at a special element not of this name and ignores the tag (UI-EST-26)
      if (!OWN_STEPS.has(name) && !TABLE_PARTS.has(name) && SPECIAL.has(el.name)) return [];
    }
    return [];
  }
}

// ---------------------------------------------------------------------------
// Reading a mockup
// ---------------------------------------------------------------------------

// Every *.html file under the folder (UI-EST-3), as folder-relative "/" paths in byte order.
function htmlFiles(dir) {
  const out = [];
  const walk = (rel) => {
    let entries;
    try { entries = fs.readdirSync(path.join(dir, ...(rel === '' ? [] : rel.split('/'))), { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      const r = rel === '' ? e.name : `${rel}/${e.name}`;
      // dirent.isDirectory() is false for a symlink, which also keeps a link loop out of the scan
      if (e.isDirectory()) {
        if (e.name !== 'node_modules') walk(r);
      } else if (e.isFile() && e.name.toLowerCase().endsWith('.html')) {
        out.push(r);
      }
    }
  };
  walk('');
  return out.sort(cmp);
}

function readFileTags(text) {
  const tags = [];
  const untagged = [];
  const nest = new Nesting();
  scan(text, (t) => {
    if (!t.foreign) nest.closeImplied(t.name);
    const tagged = t.attrs.has('data-ds');
    if (tagged) {
      tags.push({
        line: t.line,
        value: t.attrs.get('data-ds'),
        change: t.attrs.has('data-ds-change') ? t.attrs.get('data-ds-change') : null,
      });
    } else if (!t.foreign && CANDIDATES.has(t.name) && nest.taggedOpen === 0) {
      const hidden = t.name === 'input' && (t.attrs.get('type') || '').trim().toLowerCase() === 'hidden';
      if (!hidden) untagged.push({ line: t.line, element: t.name });
    }
    return nest.open(t.name, tagged, t.foreign, t.selfClosing, t.ns, t.ip);
  }, (t) => {
    if (t.node) {
      if (t.guard && nest.htmlOpenInside(t.node)) return false;
      nest.closeNode(t.node);
      return null;
    }
    return nest.end(t.name, t.foreignMiss);
  });
  return { tags, untagged };
}

// "<ID>" or "<ID>@<version>" (UI-MCK-5); returns {id, version|null} or {reason}.
function parseTagValue(raw) {
  const v = raw.trim();
  if (v === '') return { reason: 'empty data-ds value' };
  const at = v.indexOf('@');
  const id = at < 0 ? v : v.slice(0, at);
  if (!ID_RE.test(id)) return { reason: `${JSON.stringify(id)} is not an element ID of the form DS-<NAME>` };
  if (at < 0) return { id, version: null };
  const token = v.slice(at + 1);
  if (token === '' || /\s/.test(token)) return { reason: `${JSON.stringify(token)} is not a version token` };
  return { id, version: token };
}

function splitChanges(value) {
  return value.split('|').map((c) => c.trim()).filter((c) => c !== '');
}

// ---------------------------------------------------------------------------
// Similar existing elements (UI-EST-32..37): a hint for the reviewer, never a verdict
// ---------------------------------------------------------------------------

// An explicit role written in a sample: the `role="..."` attribute of web markup, the `role` or
// `accessibilityRole` prop of React Native (a string literal, bare or in braces). The lookbehind keeps
// `aria-role` and `data-role` out; an implicit role of a native tag is never counted (UI-EST-36).
const ROLE_RE = /(?<![\w-])(?:role|accessibilityRole)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(?:"([^"]*)"|'([^']*)')\s*\})/gi;

// The feature set of a resolved element (UI-EST-32). A sample that cannot be read is skipped for the
// role part only (UI-EST-34).
function featureSet(root, el) {
  const f = new Set();
  for (const s of el.states) f.add(`state:${s.name}`);
  for (const e of el.events) f.add(`event:${e.name}`);
  for (const t of el.textSlots) f.add(`textSlot:${t.name}`);
  // roles come from the element's own samples, never from a base's (UI-PAL-12)
  for (const s of el.ownStates) {
    if (s.noVisual) continue; // UI-PAL-37: a state with no visual has no sample to read
    let text;
    try { text = fs.readFileSync(path.join(root, ...s.sample.split('/')), 'utf8'); } catch (_) { continue; }
    for (const m of text.matchAll(ROLE_RE)) {
      const v = (m[1] ?? m[2] ?? m[3] ?? m[4]).trim();
      if (v !== '') f.add(`role:${v}`);
    }
  }
  return f;
}

// The draft spec of a new element, `<mockup>/<ID>.json` (UI-EST-35), resolved against the palette. A draft lies
// in no entity folder, so its level is the one it states and must be base or block (UI-EST-39).
// Returns {level, element} or {reason}; a missing or invalid draft is "no data", never a finding (UI-EST-37).
function readDraft(root, abs, rel, palette, id) {
  const file = path.join(abs, `${id}.json`);
  const shown = rel === '.' ? `${id}.json` : `${rel}/${id}.json`;
  let text;
  try { text = fs.readFileSync(file, 'utf8').replace(/^﻿/, ''); } catch (_) { return { reason: `no draft spec ${shown}` }; }
  let r;
  try { r = entities.parsePassport(root, fs.realpathSync(root), text, undefined); } catch (e) { return { reason: `draft spec ${shown} is unreadable: ${e.message}` }; }
  if (r.reason) return { reason: `draft spec ${shown} is invalid: ${r.reason}` };
  if (r.own.id !== id) return { reason: `draft spec ${shown} is invalid: "id" ${r.own.id} must equal the file base name ${id}` };
  const d = linkage.resolveDraft(palette, r.level, r.own);
  if (d.reason) return { reason: `draft spec ${shown} is invalid: ${d.reason}` };
  return d;
}

// Up to three palette elements with the highest Jaccard score, score 0 never listed (UI-EST-33).
// Scores are compared as fractions, so equal scores are equal and tie in byte order of the ID.
function similarTo(palette, feats, featsOf) {
  const rows = [];
  for (const id of palette.elements.keys()) {
    const other = featsOf(id);
    let inter = 0;
    for (const x of feats) if (other.has(x)) inter++;
    const union = feats.size + other.size - inter;
    if (inter > 0) rows.push({ id, inter, union });
  }
  rows.sort((a, b) => b.inter * a.union - a.inter * b.union || cmp(a.id, b.id));
  return rows.slice(0, 3).map((r) => ({ id: r.id, score: (r.inter / r.union).toFixed(2) }));
}

function estimate(root, mockupArg, allowUntagged) {
  // readPalette returns each element with its resolved contract (UI-PAL-11), so a tagged instance of a derived
  // element is judged against it (UI-EST-2); the version a tag names is the element's own.
  const palette = linkage.readPalette(root);
  // UI-ROOT-5: with a layout file a mockup that exists from the working directory is taken as written, else it is
  // looked for below the application root; without one it is resolved from the root, as it always was.
  const abs = uiRoot.argPath(root, mockupArg, root);
  let isDir = false;
  try { isDir = fs.statSync(abs).isDirectory(); } catch (_) { /* reported below */ }
  if (!isDir) throw new UsageError(`mockup ${JSON.stringify(mockupArg)} is not a directory`);
  const rel = path.relative(path.resolve(root), abs).split(path.sep).join('/') || '.';
  const inRoot = (f) => (rel === '.' ? f : `${rel}/${f}`);

  const findings = linkage.malformedLines(palette);
  const files = htmlFiles(abs);
  if (files.length === 0) findings.push(`EMPTY ${rel}: no HTML file`);

  const ids = new Map(); // id -> {count, changes: Set}
  const untagged = [];
  const perFile = []; // {file (relative to the mockup folder), ids: Set} for the screens array (UI-EST-40)
  for (const f of files) {
    const r = readFileTags(fs.readFileSync(path.join(abs, ...f.split('/')), 'utf8'));
    const file = inRoot(f);
    const fileIds = new Set();
    perFile.push({ file: f, ids: fileIds });
    for (const u of r.untagged) untagged.push({ file, line: u.line, element: u.element });
    for (const t of r.tags) {
      const p = parseTagValue(t.value);
      if (p.reason) { findings.push(`BADTAG ${file}:${t.line}: ${p.reason}`); continue; }
      const el = palette.elements.get(p.id);
      if (el && p.version !== null && p.version !== String(el.version)) {
        findings.push(`STALE ${file}:${t.line}: ${p.id}@${p.version} tagged, current version is ${el.version}`);
        continue;
      }
      fileIds.add(p.id);
      if (!ids.has(p.id)) ids.set(p.id, { count: 0, changes: new Set() });
      const e = ids.get(p.id);
      e.count++;
      // a change on an ID the palette lacks is ignored (UI-MCK-6)
      if (el && t.change !== null) for (const c of splitChanges(t.change)) e.changes.add(c);
    }
  }
  // by default an untagged element is a finding like BADTAG / STALE (UI-EST-9); --allow-untagged keeps it a report entry
  if (!allowUntagged) for (const u of untagged) findings.push(`UNTAGGED ${u.file}:${u.line} ${u.element}`);
  const unique = [...new Set(findings)].sort(cmp);
  if (unique.length > 0) return { findings: unique };

  const report = { extended: [], mockup: rel, new: [], reused: [], screens: [], untagged: [], version: 1 };
  const featCache = new Map();
  const featsOf = (id) => {
    if (!featCache.has(id)) featCache.set(id, featureSet(root, palette.elements.get(id)));
    return featCache.get(id);
  };
  const levelOf = new Map(); // id -> base | block | null (UI-EST-39)
  for (const id of [...ids.keys()].sort(cmp)) {
    const e = ids.get(id);
    const el = palette.elements.get(id);
    if (!el) {
      // the similar-elements hint (UI-EST-33, UI-EST-37): `similar` is the list, [] for none and null
      // for no data, with `similarReason` then naming why; it adds to the entry and changes no verdict
      const d = readDraft(root, abs, rel, palette, id);
      // the level of a new element is the level of a usable draft; a missing or invalid one gives null
      const level = d.reason ? null : d.element.level;
      levelOf.set(id, level);
      if (d.reason) report.new.push({ count: e.count, id, level, similar: null, similarReason: d.reason });
      else report.new.push({ count: e.count, id, level, similar: similarTo(palette, featureSet(root, d.element), featsOf), similarReason: null });
    } else if (e.changes.size > 0) {
      levelOf.set(id, el.level);
      report.extended.push({ changes: [...e.changes].sort(cmp), count: e.count, id, level: el.level, version: el.version });
    } else {
      levelOf.set(id, el.level);
      report.reused.push({ count: e.count, id, level: el.level, version: el.version });
    }
  }
  // base, then block, then null; within a level by ID in byte order (UI-EST-39)
  const rank = (l) => (l === 'base' ? 0 : l === 'block' ? 1 : 2);
  const byLevel = (a, b) => rank(a.level) - rank(b.level) || cmp(a.id, b.id);
  for (const g of [report.reused, report.extended, report.new]) g.sort(byLevel);
  // the screens (UI-EST-40): one entry per HTML file, the block IDs it tags; a report entry only
  report.screens = perFile
    .map((pf) => ({ blocks: [...pf.ids].filter((id) => levelOf.get(id) === 'block').sort(cmp), file: pf.file }))
    .sort((a, b) => cmp(a.file, b.file));
  report.untagged = untagged
    .sort((a, b) => cmp(a.file, b.file) || a.line - b.line || cmp(a.element, b.element))
    .map((u) => ({ element: u.element, file: u.file, line: u.line }));
  return { report };
}

function textForm(r) {
  const lv = (e) => (e.level === null ? 'unknown' : e.level);
  const lines = [`ui-estimate: ${r.reused.length} reused, ${r.extended.length} extended, ${r.new.length} new, ${r.untagged.length} untagged, ${r.screens.length} screens`];
  for (const e of r.reused) lines.push(`REUSED ${lv(e)} ${e.id}@${e.version} x${e.count}`);
  for (const e of r.extended) lines.push(`EXTENDED ${lv(e)} ${e.id}@${e.version} x${e.count}: ${e.changes.join(' | ')}`);
  for (const e of r.new) lines.push(`NEW ${lv(e)} ${e.id} x${e.count}`);
  for (const u of r.untagged) lines.push(`UNTAGGED ${u.file}:${u.line} ${u.element}`);
  // after every other line, so the lines of the estimate itself stay as they were (UI-EST-34)
  for (const e of r.new) {
    if (e.similar === null) lines.push(`SIMILAR ${e.id} no data: ${e.similarReason}`);
    else if (e.similar.length === 0) lines.push(`SIMILAR ${e.id} none`);
    else for (const s of e.similar) lines.push(`SIMILAR ${e.id} ${s.id} ${s.score}`);
  }
  for (const s of r.screens) lines.push(`SCREEN ${s.file}: ${s.blocks.length === 0 ? 'none' : s.blocks.join(' ')}`);
  return lines.join('\n') + '\n';
}

// Object keys of every entry above are already inserted in byte order, so JSON.stringify keeps them.
function jsonForm(r) {
  return JSON.stringify(r, null, 2) + '\n';
}

function parseArgs(argv) {
  let root = process.cwd();
  let json = false;
  let allowUntagged = false;
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') {
      if (i + 1 >= argv.length) throw new UsageError('option --root needs a directory');
      root = path.resolve(argv[++i]);
    } else if (a === '--json') {
      json = true;
    } else if (a === '--allow-untagged') {
      allowUntagged = true;
    } else if (a.startsWith('-')) {
      throw new UsageError(`unknown option ${a}`);
    } else {
      positional.push(a);
    }
  }
  if (positional.length === 0) throw new UsageError('missing <mockup> folder');
  if (positional.length > 1) throw new UsageError(`unexpected argument ${JSON.stringify(positional[1])}`);
  // UI-ROOT-5: the project root is the application root, whichever directory the command starts in.
  return { mockup: positional[0], root: uiRoot.appRootOf(root), json, allowUntagged };
}

function main() {
  try {
    const { mockup, root, json, allowUntagged } = parseArgs(process.argv.slice(2));
    const r = estimate(root, mockup, allowUntagged);
    if (r.findings) {
      process.stdout.write(r.findings.join('\n') + '\n');
      process.exitCode = 1;
    } else {
      process.stdout.write(json ? jsonForm(r.report) : textForm(r.report));
      process.exitCode = 0;
    }
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`ui-estimate: ${e.message}\n`);
      process.exitCode = 2;
    } else {
      throw e;
    }
  }
}

if (require.main === module) main();

module.exports = { scan, readFileTags, parseTagValue, estimate };
