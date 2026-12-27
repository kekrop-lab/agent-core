// ui-web-markup.cjs — the markup scanner that edits HTML in place by offset, shared by ui-web-embed.cjs (the refresh of the
// embedded copies in samples, facts UI-WEB-150 to UI-WEB-160) and the cleanup modules a framework layer ships for it (UI-WEB-156).
// Not a command: it is required. Node core only.
//
// It is the tag reader of the class-ownership check (ui-web-class-ownership.cjs, one reader for every script of the layer
// that reads a sample) turned into a list of tokens and of elements with offsets, so a caller can replace one element
// or one attribute and leave every other byte of the text as it was. It builds no tree and rewrites nothing itself, and it
// is no HTML parser: an end tag closes the nearest open element of its name, as the class-ownership scanner does, and
// the implied end tags of HTML (an unclosed <p> or <li>) are not modelled, so such an element has `closed` false and the
// caller decides.

'use strict';

const { ParseError, readTag, VOID, RAW_TEXT, HTML_SPACE, htmlTrim, htmlTokens } = require('./ui-web-class-ownership.cjs');

// The tokens of `text` in order: {type: 'comment' | 'decl' | 'end' | 'start', start, end}; an end token has `name`; a
// start token has `name`, `attrs` (Map, the first of a repeated name wins), `spans` (every attribute as written, see
// readTag), `selfClosing` (written `/>`) and `void` (a void element by name: HTML ignores `/>` on any other element, so it is not void here; `elements()` lets it end only in foreign content). The content of
// script, style, textarea and title is text and yields no token. A construct that runs to the end of the text throws ParseError.
function tokenize(text) {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt < 0) break;
    if (text.startsWith('<!--', lt)) {
      const close = text.indexOf('-->', lt + 4);
      if (close < 0) throw new ParseError('a comment is not closed');
      tokens.push({ type: 'comment', start: lt, end: close + 3 });
      i = close + 3;
      continue;
    }
    if (text[lt + 1] === '!' || text[lt + 1] === '?') {
      const close = text.indexOf('>', lt);
      if (close < 0) throw new ParseError('a declaration is not closed');
      tokens.push({ type: 'decl', start: lt, end: close + 1 });
      i = close + 1;
      continue;
    }
    if (text[lt + 1] === '/') {
      const close = text.indexOf('>', lt);
      if (close < 0) throw new ParseError('an end tag is not closed');
      tokens.push({ type: 'end', name: htmlTrim(text.slice(lt + 2, close)).toLowerCase(), start: lt, end: close + 1 });
      i = close + 1;
      continue;
    }
    if (!/[A-Za-z]/.test(text[lt + 1] || '')) { i = lt + 1; continue; } // a bare "<" in text
    const tag = readTag(text, lt);
    const isVoid = VOID.has(tag.name);
    tokens.push({ type: 'start', name: tag.name, start: lt, end: tag.end, attrs: tag.attrs, spans: tag.spans, selfClosing: tag.selfClosing, void: isVoid });
    i = tag.end;
    if (!isVoid && RAW_TEXT.has(tag.name)) {
      // The content is text, not markup: skip to the end tag, whose absence is a parse error.
      const m = new RegExp(`</${tag.name}[\\t\\n\\f\\r >]`, 'i').exec(text.slice(i));
      if (m === null) throw new ParseError(`<${tag.name}> is not closed`);
      i += m.index;
    }
  }
  return tokens;
}

// The elements of `text` in document order: the start token (`start` and `tagEnd` bound the start tag) plus {index, parent
// (index or -1), end}. `end` is the offset after its end tag (after the start tag for a void one), `closeStart` the offset of its
// end tag (equal to `end` for a void one); both are null and `closed` is false for an element no end tag closes.
const FOREIGN = new Set(['svg', 'math']);

function elements(text) {
  const list = [];
  const open = [];
  for (const t of tokenize(text)) {
    if (t.type === 'start') {
      const parentIdx = open.length > 0 ? open[open.length - 1] : -1;
      const el = { ...t, tagEnd: t.end, index: list.length, parent: parentIdx, end: null, closeStart: null, closed: false };
      // `/>` closes an element in foreign content (svg, math) and on a void element only; on any other HTML element a browser
      // ignores it and the element stays open. `inForeign` is inherited from the parent, so the test is O(1) at any depth.
      const foreign = FOREIGN.has(t.name) || (parentIdx >= 0 && list[parentIdx].inForeign === true);
      el.inForeign = foreign;
      const ends = t.void || (t.selfClosing && foreign);
      if (ends) { el.end = t.end; el.closeStart = t.end; el.closed = true; el.void = true; }
      list.push(el);
      if (!ends) open.push(el.index);
    } else if (t.type === 'end') {
      // An end tag closes the nearest open element of its name; a stray one is ignored, as a browser does.
      for (let k = open.length - 1; k >= 0; k--) {
        if (list[open[k]].name === t.name) {
          const el = list[open[k]];
          el.end = t.end;
          el.closeStart = t.start;
          el.closed = true;
          open.length = k;
          break;
        }
      }
    }
  }
  return list;
}

// The offsets of the line breaks (an LF, a CRLF as one, a lone CR; the offset is that of the last character of the break) of the last few texts `lineOf` was asked about, so a caller that asks
// once per element pays one pass per text (a scan from the start of the text per call is quadratic in the size of the file, UI-WEB-209).
// Keyed by the text itself; a few entries, so a run over many files keeps no more than a few of them alive.
const NEWLINES_KEPT = 4;
const newlines = new Map();
function newlinesOf(text) {
  let a = newlines.get(text);
  if (a === undefined) {
    a = [];
    // One break per CRLF (the offset of its LF), per lone CR and per LF; one pass, so the lookup stays a binary search.
    const BREAK = /\r\n?|\n/g;
    for (let m = BREAK.exec(text); m !== null; m = BREAK.exec(text)) a.push(m.index + m[0].length - 1);
    if (newlines.size >= NEWLINES_KEPT) newlines.delete(newlines.keys().next().value);
    newlines.set(text, a);
  }
  return a;
}

// The 1-based line of the offset `at` in `text`: one plus the number of newlines before `at`, found by a binary search.
function lineOf(text, at) {
  const a = newlinesOf(text);
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] < at) lo = mid + 1; else hi = mid;
  }
  return lo + 1;
}

// `text` with the edits applied; each edit is {start, end, insert} on offsets of the original, no two overlapping. Every
// byte outside the edits stays.
function applyEdits(text, edits) {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  let out = '';
  let at = 0;
  for (const e of sorted) {
    if (e.start < at) throw new RangeError(`overlapping edits at offset ${e.start}`);
    out += text.slice(at, e.start) + e.insert;
    at = e.end;
  }
  return out + text.slice(at);
}

// The offset just after the tag name of the start tag of `el`.
function nameEnd(text, el) {
  let j = el.start + 1;
  while (j < text.length && !/[\t\n\f\r />]/.test(text[j])) j++;
  return j;
}

// The edit that removes the attribute `span` of the start tag of `el` with the white space before it.
function removal(text, el, span) {
  let lo = nameEnd(text, el);
  for (const s of el.spans) if (s.end <= span.start && s.end > lo) lo = s.end;
  let from = span.start;
  while (from > lo && HTML_SPACE.test(text[from - 1])) from--;
  return { start: from, end: span.end, insert: '' };
}

// The attribute that lets the content text of one node hold phrasing markup (UI-WEB-656).
const INLINE = 'data-ds-text-inline';
// The HTML phrasing content that is allowed there, and the names of it whose content HTML judges itself (UI-WEB-659).
const PHRASING = new Set(('a abbr area audio b bdi bdo br button canvas cite code data datalist del dfn em embed i iframe img input ins kbd label map mark math meter object '
  + 'output picture progress q rp rt ruby s samp select small span strong sub sup svg textarea time u var video wbr').split(' '));
const PHRASING_OPAQUE = new Set('svg math select datalist picture audio video object map'.split(' '));

// The entry of the content text that `el` marks as inline, or null: the value is one name that its `data-ds-text` lists.
function inlineName(el) {
  if (!el.attrs.has(INLINE)) return null;
  const v = htmlTrim(el.attrs.get(INLINE));
  return v !== '' && !v.includes('@') && htmlTokens(el.attrs.get('data-ds-text') || '').includes(v) ? v : null;
}

// The index of the first element in the content of `els[i]` that is no phrasing content, or -1. An element tagged `data-ds` is judged by its
// root alone, as what it holds belongs to its own element; so is one whose content HTML judges. One pass over the content.
function inlineRefused(els, i) {
  const end = els[i].end === null ? Infinity : els[i].end;
  let skipTo = -1;
  for (let k = i + 1; k < els.length && els[k].start < end; k++) {
    const e = els[k];
    if (e.start < skipTo) continue;
    // A name with a hyphen is a custom element.
    if (!PHRASING.has(e.name) && !e.name.includes('-')) return k;
    if (PHRASING_OPAQUE.has(e.name) || (e.attrs.has('data-ds') && htmlTrim(e.attrs.get('data-ds')).split('@')[0] !== '')) skipTo = e.end === null ? Infinity : e.end;
  }
  return -1;
}

// Whether element `i` lies in the content of an element that carries the attribute: that content is opaque, as a slot fill is. Found once per
// parsed text, parents first, since a caller asks for element after element of a page that nests thousands deep.
const opaqueOf = new WeakMap();
function underInline(els, i) {
  let under = opaqueOf.get(els);
  if (under === undefined) {
    under = new Uint8Array(els.length);
    for (let k = 0; k < els.length; k++) {
      const p = els[k].parent;
      if (p >= 0 && (under[p] === 1 || els[p].attrs.has(INLINE))) under[k] = 1;
    }
    opaqueOf.set(els, under);
  }
  return under[i] === 1;
}

module.exports = { INLINE, inlineName, inlineRefused, underInline, HTML_SPACE, htmlTrim, htmlTokens, ParseError, tokenize, elements, lineOf, applyEdits, nameEnd, removal };
