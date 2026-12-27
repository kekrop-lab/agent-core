// ui-web-embed-convert.cjs — the work of `ui-web-embed.cjs convert [--dry-run]` (facts UI-WEB-192 to UI-WEB-211, UI-DSG-64 to UI-DSG-69): the
// one-time conversion of the embedded copies that carry no instance marks into instances, and the inference of the text and slot marks
// the samples of their elements lack. Not a command: it is required by ui-web-embed.cjs, which hands it the parsed files, the palette
// and the sample resolution of the refresh, so the parser, the marks, the ownership rule and the depth and size bounds are those of
// `refresh` and there is no second copy of them. Node core only.
//
// In short:
//   - a copy is an element tagged `data-ds` that is no instance (`data-ds-state`) and no extension (`data-ds-change`); it matches a state
//     of its element when the sample of that state, with the marks it carries, expands to the copy up to insignificant whitespace
//     (UI-WEB-194, UI-WEB-210): the copy may differ in the texts and attribute values the marks name, in the content of a marked slot and
//     in the classes after the class value of the root, and in nothing else; the marks of the nested instances inside the fill of a closed
//     slot are such marks too (UI-WEB-434), judged by their node like a passed-through mark, while the rest of that fill is compared as written;
//   - the missing marks are inferred from the copies that differ from a sample only at a place that can be marked (UI-WEB-198 to
//     UI-WEB-202), then each copy that matches one state gets the marks of its instance, inner copies first (UI-WEB-197, UI-WEB-204);
//   - the work is done on the texts in memory in rounds until a round changes nothing, so the outcome depends on the files and the
//     palette only and a second run changes nothing; only insertions of mark attributes are ever made (UI-WEB-203), the reordering of the
//     attributes of a start tag into the order of the expansion (UI-WEB-479, UI-WEB-481), and the reordering
//     of the root classes of a copy of several states (UI-WEB-233);
//   - the whole result is judged once by the code of `check`; where it adds a failing finding, the marks and copies behind it are withheld and the
//     run is made again (UI-WEB-585 to UI-WEB-587);
//   - a copy may also match a set of several states of its element: the composition of that set (ui-web-embed-compose.cjs, the one
//     `refresh` writes) is the sample it is compared with (UI-WEB-230). The sets compared follow from the copy (UI-WEB-231, UI-WEB-232).

'use strict';

const composer = require('./ui-web-embed-compose.cjs');
const markup = require('./ui-web-markup.cjs');

const PRE = new Set(['pre', 'textarea']);
const WS = ' \t\n\r\f';
const isWsChar = (ch) => ch !== undefined && ch !== '' && WS.includes(ch);
const isWsOnly = (s) => { for (let i = 0; i < s.length; i++) if (!isWsChar(s[i])) return false; return true; };
const MAX_ROUNDS = 100;

// The children of every element of `side` ({text, els}), once per element list.
const kidsCache = new WeakMap();
function kidsOf(side) {
  let k = kidsCache.get(side.els);
  if (k === undefined) {
    k = side.els.map(() => []);
    side.els.forEach((e, i) => { if (e.parent >= 0) k[e.parent].push(i); });
    kidsCache.set(side.els, k);
  }
  return k;
}

// The content nodes of the element `idx` after the insignificant whitespace is set aside (UI-WEB-210): {k: 't', s, off} for a text and
// {k: 'e', idx} for a child element. In `pre` and `textarea`, at any depth, nothing is set aside.
function nodesOf(side, idx, pre) {
  const { text, els } = side;
  const e = els[idx];
  let out = [];
  let cur = e.tagEnd;
  const gap = (a, b) => { if (b > a) out.push({ k: 't', s: text.slice(a, b), off: a }); };
  for (const c of kidsOf(side)[idx]) {
    gap(cur, els[c].start);
    out.push({ k: 'e', idx: c });
    cur = els[c].end;
  }
  gap(cur, e.closeStart);
  if (pre) return out;
  // A whitespace-only text that has a sibling element is absent.
  if (out.some((n) => n.k === 'e')) out = out.filter((n) => n.k === 'e' || !isWsOnly(n.s));
  if (out.length > 0 && out[0].k === 't') {
    let l = 0;
    while (l < out[0].s.length && isWsChar(out[0].s[l])) l++;
    out[0] = { k: 't', s: out[0].s.slice(l), off: out[0].off + l };
  }
  const last = out.length - 1;
  if (last >= 0 && out[last].k === 't') {
    let n = out[last].s.length;
    while (n > 0 && isWsChar(out[last].s[n - 1])) n--;
    out[last] = { k: 't', s: out[last].s.slice(0, n), off: out[last].off };
  }
  return out.filter((n) => n.k === 'e' || n.s !== '');
}

// A start tag with the whitespace between its attributes, after its name and before `>` or `/>` made one space or none (UI-WEB-210): a
// formatter wraps a long start tag by the depth it stands at, so that whitespace is no difference. The attributes, as written, are; their
// order is not (UI-WEB-479), unless the tag repeats a name (UI-WEB-480), when it is compared as written, order included. A tag that
// cannot be read is its own text. `ordered` keeps the order of every tag: the comparison that the copies of the earlier releases had.
const nameCmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const repeatsName = (spans) => new Set(spans.map((s) => s.name)).size !== spans.length;
// The indexes of `spans` in the order of the comparison: by name, or as written when a name repeats.
const comparedOrder = (spans, ordered) => {
  const ix = spans.map((_, i) => i);
  return ordered || repeatsName(spans) ? ix : ix.sort((p, q) => nameCmp(spans[p].name, spans[q].name));
};
function spaced(tag, ordered = false) {
  let e;
  try { e = markup.elements(tag)[0]; } catch (err) { if (err instanceof markup.ParseError) return tag; throw err; }
  if (e === undefined) return tag;
  return `<${tag.slice(1, 1 + tag.slice(1).search(/[\t\n\f\r />]/))}${comparedOrder(e.spans, ordered).map((i) => ` ${tag.slice(e.spans[i].start, e.spans[i].end)}`).join('')}${e.selfClosing ? '/>' : '>'}`;
}

// The element `idx` of `side` as one string in which two elements are equal exactly when the plain comparison of UI-WEB-194 finds no
// difference between them (the start tags as UI-WEB-216 compares them but for the order of their attributes, which is kept: the instance that `convert` writes holds the order of the expansion, UI-WEB-481, and `check` reads the bytes; the content as UI-WEB-210 does, the end tag as written). Iterative:
// the content of an instance may nest far past the stack of the walk.
function canon(side, idx) {
  const out = [];
  const todo = [{ idx, pre: false }];
  while (todo.length > 0) {
    const t = todo.pop();
    if (typeof t === 'string') { out.push(t); continue; }
    const e = side.els[t.idx];
    const inPre = t.pre || PRE.has(e.name);
    out.push(`<${JSON.stringify(spaced(side.text.slice(e.start, e.tagEnd), true))}`);
    todo.push(`>${JSON.stringify(side.text.slice(e.closeStart, e.end))}`);
    const nodes = nodesOf(side, t.idx, inPre);
    for (let i = nodes.length - 1; i >= 0; i--) todo.push(nodes[i].k === 't' ? `t${JSON.stringify(nodes[i].s)}` : { idx: nodes[i].idx, pre: inPre });
  }
  return out.join('');
}

// What an override of a text may hold: `readInstance` (ui-web-embed.cjs) refuses a text that has a `<` in it, so a text with a comment or a
// bare `<` is no text for a mark: it is a child list, and the mark is a slot. One predicate for the matching and the inference.
const isPlainText = (s) => !s.includes('<');

// The start of every line of a file, once per parsed file, so a line is found by a binary search (a scan from the start of the file per
// copy is quadratic in the size of the file).
const lineStarts = new WeakMap();
function lineAt(f, off) {
  let a = lineStarts.get(f);
  if (a === undefined) {
    a = [0];
    // A line break is what an editor shows as one: an LF, a CRLF (one) and a lone CR. A form feed is no break: the number is for a human to jump to.
    const BREAK = /\r\n?|\n/g;
    for (let m = BREAK.exec(f.text); m !== null; m = BREAK.exec(f.text)) a.push(m.index + m[0].length);
    lineStarts.set(f, a);
  }
  let lo = 0;
  let hi = a.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (a[mid] <= off) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}

// The offset, in the file as it was read (`was`), of the offset `off` of `now`, a text of that file or of the part of it from the element `from` on.
// The run only adds, moves and rewrites attributes, so an element keeps its index and every text outside a start tag is as it was: an offset
// there keeps its distance to the tag before it, and one inside a start tag is that of the attribute of the same name, else of the element.
function offsetAsRead(was, now, off, from) {
  let lo = -1;
  let hi = now.els.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (now.els[mid].start <= off) lo = mid; else hi = mid - 1;
  }
  if (lo < 0) return off;
  const el = now.els[lo];
  const old = was.els[from + lo];
  if (off < el.tagEnd) {
    const span = el.spans.find((s) => s.start <= off && off < s.end);
    const same = span === undefined ? undefined : old.spans.find((s) => s.name === span.name);
    return same === undefined ? old.start : same.start;
  }
  // The last end of a tag before `off`: the start tag of the element, or the end tag of it or of an element around it.
  let at = el.tagEnd;
  let oldAt = old.tagEnd;
  for (let i = lo; i >= 0; i = now.els[i].parent) {
    const e = now.els[i];
    if (e.closed && e.end <= off && e.end > at) { at = e.end; oldAt = was.els[from + i].end; }
  }
  return oldAt + (off - at);
}

// The one function that gives a line `convert` prints: that of the file as it was read, whatever the run has written into it since.
const lineAsRead = (was, now, off, from = 0) => lineAt(was, offsetAsRead(was, now, off, from));

// The same for the line `n` of a finding of `check`, counted in `now`, whose first line is line `base` + 1 of the file: of the elements on that
// line, the one tagged `id` is named.
function findingLine(was, now, n, id, from = 0, base = 0) {
  const on = now.els.filter((e) => lineAt(now, e.start) + base === n);
  const hit = on.find((e) => (e.attrs.get('data-ds') || '').split('@')[0].trim() === id) || on[0];
  return hit === undefined ? n : lineAsRead(was, now, hit.start, from);
}

// The walk of a copy follows the sample down, one call per level of its nesting, so the depth of a sample is bounded (the stack is).
const MAX_WALK_DEPTH = 500;

const cmpText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const firstDiffAt =(a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };

// UI-WEB-397: the attribute of the sample of an outer element at the slot of a nested instance; `convert` keeps it and never writes it.
const CLOSED = 'data-ds-closed-slot';
// UI-WEB-537: the attribute that opens the slot of a nested instance inside a closed fill; like the closed one it is kept and never written by `convert` (UI-WEB-548).
const OPEN = 'data-ds-open-slot';

// One conversion of the tree as the files are now, the marks and copies of `banned` withheld (UI-WEB-586) and the copies of `needed`, which
// converted only with them, told why. Writes nothing: returns {code, lines, writes, journal}.
function convertOnce(env, banned, needed) {
  const journal = { marks: [], copies: [], uses: [] };
  const { dryRun, palette, files, shownBy, loadFile, setText: setTextRaw, resetSources, resolveSample, ownedOfParent, ownedOfElement, parseFile, checkInstance } = env;
  // The index of the readers of the state samples (`readersOf`) is dropped with every text that changes.
  let readerIndex = null;
  const setText = (rel, text) => { readerIndex = null; setTextRaw(rel, text); };
  // The scope of the paths (UI-WEB-320 to UI-WEB-326) is a choice of files. Everything is read, judged and rewritten in memory as in a run with
  // no path; only what is written, printed and counted is limited to the files of the scope, and the marks inferred for a sample outside it
  // are withheld.
  const inScope = env.inScope === undefined || env.inScope === null ? () => true : env.inScope;
  // UI-WEB-613: every loop over samples names the unit in work (`env.during`).
  const { during, whereOf } = env;
  const fileAt = (rel) => whereOf(rel);
  const stateAt = (id) => (st) => ({ rel: typeof st.sample === 'string' ? st.sample : null, id, state: st.name });
  const { hasDs, tagIdOf, tokens, spanOf, removal, nameEnd, rootEdits, readMarks, hasChange, markup, VOID, cmp, ATTRS, MAX_DEPTH, MAX_SIZE, startName, endNameSpan, fillRecordOf, marksSlotName } = env.helpers;

  // ---------------------------------------------------------------------------
  // Copies
  // ---------------------------------------------------------------------------

  const ownCache = new WeakMap();
  // The own element of a sample is the first element tagged with the ID of an entity the file shows (UI-WEB-152).
  const ownSet = (f) => {
    let s = ownCache.get(f);
    if (s === undefined) {
      s = new Set();
      for (const e of shownBy.get(f.rel) || []) {
        if (!palette.has(e.id)) continue;
        const first = f.els.find((x) => hasDs(x) && tagIdOf(x.attrs.get('data-ds')) === e.id);
        if (first !== undefined) s.add(first.index);
      }
      ownCache.set(f, s);
    }
    return s;
  };

  // Whether the node `p` of an instance may hold phrasing markup, by the sample of the element of the nearest instance around it (UI-WEB-662).
  const permittedText = (f, p) => {
    let a = f.owner[p];
    while (a >= 0 && !f.els[a].attrs.has('data-ds-state')) a = f.els[a].parent >= 0 ? f.owner[f.els[a].parent] : -1;
    return a >= 0 && env.inlineNodesOf(f, a).has(p);
  };

  // The copies of the file (UI-WEB-193): in document order, each {el, id, depth (1 for a copy outside every copy), marksOnly (marks and no
  // state), tooDeep}. An instance is left as it is, but its filled slots are scanned for copies; an extension is left whole; nothing below a copy past the
  // nesting cap is read (UI-WEB-209). A copy written self-closing or never closed is a ParseError, as for `refresh`.
  function scanCopies(f) {
    const { els } = f;
    const own = ownSet(f);
    const list = [];
    const depth = new Int32Array(els.length);
    let skipEnd = -1;
    // `under[i]`: element i lies inside an instance; `inFill[i]`: inside a filled slot of one. An unmarked copy in a fill is a copy to
    // judge (it is no part of the expansion, UI-WEB-190 only keeps `refresh` out of it); what lies in an instance elsewhere is its expansion.
    const under = new Uint8Array(els.length);
    const inFill = new Uint8Array(els.length);
    // `inClosed[i]`: inside a closed fill of an instance (UI-WEB-445), the own markup of the element of that instance: a copy there is placed in
    // the sample of that element and `refresh` carries it, so it is neither converted nor reported here.
    const inClosed = new Uint8Array(els.length);
    // `instCount[i]`: the elements with a state among the ancestors of i and i itself. A closed slot whose nested instance stands in the sample of
    // its own element (no instance above it) is that sample's own markup, where a copy is converted; with an instance above it, the file holds an
    // expansion, and the fill is the markup of that instance's element.
    const instCount = new Int32Array(els.length);
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      const p = el.parent;
      depth[i] = p >= 0 ? depth[p] : 0;
      if (p >= 0) {
        under[i] = under[p];
        // A fill belongs to the nearest instance: below an instance the markup is its expansion again, and only a slot element of that instance opens a fill.
        // The record on an element that fills a node slot of the instance around it is no slot of that element, so its content is no fill (UI-WEB-486).
        // The content of a listed inline text is the instance's own, as a fill is: a copy there is judged (UI-WEB-664).
        inFill[i] = (under[p] && els[p].attrs.has('data-ds-text') && tokens(els[p].attrs.get('data-ds-text')).some((x) => !x.includes('@')) && env.anyInline() && permittedText(f, p)) ? 1 : (hasDs(els[p]) && els[p].attrs.has('data-ds-state') ? 0 : inFill[p]) || (under[p] && els[p].attrs.has('data-ds-slot') && !(hasDs(els[p]) && els[p].attrs.has('data-ds-state') && (fillRecordOf(f, p) || {}).attr === 'data-ds-slot') ? 1 : 0);
        // UI-WEB-540: the content of a slot that `data-ds-open-slot` opens is the instance's own fill: a copy there is judged as in any open fill.
        inClosed[i] = (inClosed[p] && !(els[p].attrs.has('data-ds-slot') && els[p].attrs.has(OPEN))) || (under[p] && els[p].attrs.has('data-ds-slot') && els[p].attrs.has(CLOSED) && instCount[f.owner[p] >= 0 ? f.owner[p] : p] >= (els[f.owner[p] >= 0 ? f.owner[p] : p].attrs.has('data-ds-state') ? 2 : 1) ? 1 : 0);
      }
      instCount[i] = (p >= 0 ? instCount[p] : 0) + (hasDs(el) && el.attrs.has('data-ds-state') ? 1 : 0);
      if (el.start < skipEnd) continue;
      if (!hasDs(el) || own.has(i)) continue;
      // UI-WEB-193, UI-WEB-486: an element that fills a node slot of the instance around it is a copy to judge (a copy in a fill), and its record is no mark.
      // UI-WEB-525: the record is `data-ds-fill`, or `data-ds-slot` where UI-WEB-527 reads it; `fillAttr` tells which one the element holds.
      const fillRec = p >= 0 && under[p] && (el.attrs.has('data-ds-slot') || el.attrs.has('data-ds-fill')) ? fillRecordOf(f, i) : null;
      const nodeFill = fillRec === null ? null : fillRec.name;
      const fillAttr = fillRec === null ? null : fillRec.attr;
      if (nodeFill !== null && !el.attrs.has('data-ds-state')) inFill[i] = 1;
      const id = tagIdOf(el.attrs.get('data-ds'));
      if (el.selfClosing && !VOID.has(el.name)) throw new markup.ParseError(`the copy <${el.name}> tagged ${id} is written self-closing`);
      if (!el.closed) throw new markup.ParseError(`the element <${el.name}> tagged ${id} is never closed`);
      if (inClosed[i]) continue;
      if (el.attrs.has('data-ds-change') && hasChange(el.attrs.get('data-ds-change'))) { skipEnd = el.end; continue; }
      // An instance counts as a level of nesting like a copy does, so the cap holds after the copies above a deep one are converted.
      if (el.attrs.has('data-ds-state')) { under[i] = 1; depth[i] += 1; continue; }
      if (under[i] && !inFill[i]) continue;
      depth[i] += 1;
      const rec = {
        el, id, depth: depth[i], tooDeep: depth[i] > MAX_DEPTH,
        marksOnly: el.attrs.has('data-ds-text') || (el.attrs.has('data-ds-slot') && fillAttr !== 'data-ds-slot') || el.attrs.has('data-ds-class') || el.attrs.has('data-ds-attr') || el.attrs.has(CLOSED) || el.attrs.has(OPEN),
        nodeFill,
        fillAttr,
      };
      if (rec.tooDeep) skipEnd = el.end;
      list.push(rec);
    }
    return list;
  }

  const parentCache = new Map();
  const parentById = (id) => {
    if (!parentCache.has(`#${id}`)) parentCache.set(`#${id}`, { ids: palette.has(id) ? [id] : [], ents: [] });
    return parentCache.get(`#${id}`);
  };
  const fileParent = (rel) => {
    if (!parentCache.has(rel)) {
      const shown = shownBy.get(rel) || [];
      parentCache.set(rel, { ids: shown.filter((e) => palette.has(e.id)).map((e) => e.id), ents: shown.filter((e) => !palette.has(e.id)) });
    }
    return parentCache.get(rel);
  };
  // The parent of a copy is the nearest `data-ds` ancestor as written (UI-WEB-195), the entity of the file where there is none or it is
  // the own element of the sample.
  const parentOf = (f, el) => {
    const a = el.parent >= 0 ? f.owner[el.parent] : -1;
    if (a < 0 || ownSet(f).has(a)) return fileParent(f.rel);
    return parentById(tagIdOf(f.els[a].attrs.get('data-ds')));
  };
  const ownedParents = new WeakMap();
  const ownedOf = (parent) => {
    if (!ownedParents.has(parent)) ownedParents.set(parent, ownedOfParent(parent));
    return ownedParents.get(parent);
  };

  // ---------------------------------------------------------------------------
  // The comparison of a copy with a sample (UI-WEB-194, UI-WEB-210)
  // ---------------------------------------------------------------------------
  // `g` = {S: the sample side, C: the file side, marks, ownedP, ownedX, rec, places}. Both sides are {text, els}. A walk is in one mode:
  //   match  the marks of the sample allow differences, the first other difference is returned;
  //   infer  as match, and a difference at a place that can be marked is recorded in g.places instead (the copy is aligned, UI-WEB-198);
  //   strict the marks of the sample are dropped and no difference is allowed (the default content of a slot);
  //   plain  nothing of the sample is a mark: the instance nested in a sample is one opaque child, compared as written (UI-WEB-200).
  //   nested as plain, but a node that the sample marks by pass-through (UI-WEB-330, g.marks.through) is judged as in match: the text or
  //          slot content there may differ as at a mark on the sample's own markup (UI-WEB-197, UI-WEB-200). Entered from a match walk only. A
  //          mark inside the fill of a closed slot is such a node as well (UI-WEB-434), the rest of that fill being compared as written.
  // A difference is {off: offset in the copy's file, place}; null is equal.

  // The value of the attribute span `s` of `text` as written between its quotes.
  const unquote = (text, s) => { const v = text.slice(s.valueStart, s.valueEnd); return v[0] === '"' || v[0] === "'" ? v.slice(1, -1) : v; };

  // UI-WEB-595, UI-WEB-596: the place of a root that differs in its classes. `se` is the root of the sample or of the composed result, so
  // without parent classes; `ce` is the root of the copy as the file holds it. A JSON string keeps a value with a line break on one line.
  function rootClassPlace(g, se, ce) {
    const list = (text, el) => { const s = spanOf(el, 'class'); return s === undefined ? 'none' : JSON.stringify(unquote(text, s)); };
    return `root class (expected ${list(g.S.text, se)}, found ${list(g.C.text, ce)})`;
  }

  function rootParents(g, se, ce) {
    const { S, C } = g;
    const sc = spanOf(se, 'class');
    const cc = spanOf(ce, 'class');
    if (cc === undefined) return { ok: true, P: [] };
    const cv = unquote(C.text, cc);
    if (g.setClasses !== undefined && sc !== undefined) {
      // A set of several states (UI-WEB-233): the classes the element owns, those of the composition included, are compared as a set,
      // the others are the parent classes, in the order written, each owned by the parent.
      const comp = new Set(g.setClasses);
      // The white space inside the value is not compared (UI-WEB-204): a copy that holds the composition's own spacing is what `refresh`
      // writes, and one with other spacing is written to it.
      const toks = tokens(cv);
      const own = toks.filter((c) => comp.has(c) || g.ownedX.has(c));
      const P = toks.filter((c) => !comp.has(c) && !g.ownedX.has(c));
      if (own.length !== comp.size || new Set(own).size !== own.length || own.some((c) => !comp.has(c)) || P.some((c) => !g.ownedP.has(c))) return { ok: false, off: cc.start };
      // The value `refresh` writes: the class of the composition, then the parent classes after one space (UI-WEB-178).
      const value = P.length === 0 ? unquote(S.text, sc) : `${unquote(S.text, sc)} ${P.join(' ')}`;
      let edit = null;
      if (value !== cv) {
        const quoted = C.text[cc.valueStart] === '"' || C.text[cc.valueStart] === "'";
        edit = quoted ? { start: cc.valueStart + 1, end: cc.valueEnd - 1, insert: value } : { start: cc.valueStart, end: cc.valueEnd, insert: `"${value}"` };
      }
      return { ok: true, P, edit };
    }
    let rest;
    if (sc === undefined) rest = cv;
    else {
      const sv = unquote(S.text, sc);
      if (cv === sv) rest = '';
      else if (cv.startsWith(`${sv} `)) rest = cv.slice(sv.length + 1);
      else return { ok: false, off: cc.start };
    }
    const P = rest === '' ? [] : rest.split(' ');
    if (P.some((c) => c === '' || !(g.ownedP.has(c) && !g.ownedX.has(c)))) return { ok: false, off: cc.start };
    return { ok: true, P };
  }

  // The attribute and the records that the expansion writes at a closed node and at a mark inside its fill (UI-WEB-442, UI-WEB-443). Each is
  // dropped from both tags when the copy holds it as the expansion writes it, and from the expected tag alone when the copy lacks it
  // (`missing`: the instance then takes the expected tag). A copy that holds one written otherwise keeps it, so the tags differ there. null
  // when a tag cannot be read.
  const CLOSED_RECORDS = ['data-ds-text', 'data-ds-slot', 'data-ds-attr', CLOSED, OPEN];
  function dropRecords(expected, cTag) {
    let ex;
    let cc;
    try { ex = markup.elements(expected)[0]; cc = markup.elements(cTag)[0]; } catch (e) { if (e instanceof markup.ParseError) return null; throw e; }
    if (ex === undefined || cc === undefined) return null;
    const exEdits = [];
    const cEdits = [];
    let missing = false;
    for (const n of CLOSED_RECORDS) {
      const a = spanOf(ex, n);
      const b = spanOf(cc, n);
      if (a === undefined) continue;
      if (b === undefined) {
        missing = true;
      } else if (expected.slice(a.start, a.end) === cTag.slice(b.start, b.end)) {
        const r = removal(cTag, cc, b);
        cEdits.push({ start: r.start, end: r.end, insert: '' });
      } else {
        continue;
      }
      const r = removal(expected, ex, a);
      exEdits.push({ start: r.start, end: r.end, insert: '' });
    }
    return { expected: markup.applyEdits(expected, exEdits), tag: markup.applyEdits(cTag, cEdits), missing };
  }

  // The first difference between the start tag `expected` (what the expansion has) and `cTag` (what the copy has). `classPlace` names the
  // place of a difference in the classes of a root; it is null below the root.
  function tagDiff(expected, cTag, ce, classPlace) {
    let ex;
    let cc;
    try { ex = markup.elements(expected)[0]; cc = markup.elements(cTag)[0]; } catch (e) { if (e instanceof markup.ParseError) return { off: ce.start, place: `element ${ce.name}` }; throw e; }
    if (ex === undefined || cc === undefined || ex.name !== cc.name) return { off: ce.start, place: `element ${ce.name}` };
    // Both tags in the order of the comparison (UI-WEB-479), so the difference named is an attribute, never an order.
    const ordered = repeatsName(ex.spans) || repeatsName(cc.spans);
    const ex1 = comparedOrder(ex.spans, ordered);
    const cc1 = comparedOrder(cc.spans, ordered);
    const n = Math.max(ex1.length, cc1.length);
    for (let i = 0; i < n; i++) {
      const a = ex.spans[ex1[i]];
      const b = cc.spans[cc1[i]];
      if (a === undefined || b === undefined || a.name !== b.name || expected.slice(a.start, a.end) !== cTag.slice(b.start, b.end)) {
        let name = (b || a).name;
        // UI-WEB-595: where the names differ at a root (or one tag has run out), a `class` that only one tag has is the difference, whatever
        // the two names are. With a `class` on both, a `class` standing across from another attribute is not: that other one is.
        if (classPlace !== null && (a === undefined || b === undefined || a.name !== b.name)) {
          if ((spanOf(ex, 'class') === undefined) !== (spanOf(cc, 'class') === undefined)) name = 'class';
          else if (a !== undefined && b !== undefined && (a.name === 'class' || b.name === 'class')) name = a.name === 'class' ? b.name : a.name;
        }
        // The offset is that of the copy as written (`ce.spans`, in the file): `cTag` may be the tag with its class value rewritten to
        // the composition's, so its own offsets are not the file's.
        return { off: b === undefined ? ce.start : ce.spans[cc1[i]].start, place: classPlace !== null && name === 'class' ? classPlace() : `attribute ${name}` };
      }
    }
    return { off: ce.start, place: `element ${ce.name}` };
  }

  // The marks at the node `si` of the sample side: those on the own markup and passed through a nested instance, by node, and those of the
  // nested instances inside the fill of a closed slot (UI-WEB-430). The latter are places of the element as well when a copy is compared with
  // a state (UI-WEB-434): the node is judged as a passed-through one, so the text, the content and the owned attribute there are the copy's own
  // and the record stays what the nested instance holds. They stand apart from the name-keyed marks, which `convert` also infers and names.
  const closedMark = (g, si) => g.marks.closedAt.get(si);
  const entriesAt = (g, si) => g.marks.entriesOf.get(si) || (closedMark(g, si) === undefined ? [] : closedMark(g, si).entries);
  // UI-WEB-504: a plain slot of a closed fill (UI-WEB-499) is a slot of the element like one on its own markup: its content is the copy's own.
  const slotAt = (g, si) => (g.marks.slotOf.has(si) ? g.marks.slotOf.get(si) : g.marks.plainSlots.has(si) ? g.marks.plainSlots.get(si) : (closedMark(g, si) === undefined || closedMark(g, si).slot === null ? undefined : closedMark(g, si).slot));
  const ownedAt = (g, si) => g.marks.owned.get(si) || (closedMark(g, si) === undefined || closedMark(g, si).owned === null ? undefined : closedMark(g, si).owned);

  // The attribute `data-ds-closed-slot` of the copy's element `ce` that stands at a slot `si` of the sample, the sample's own or one passed
  // through from a nested instance (UI-WEB-404). The attribute is no difference there, and the expansion of the instance writes it back after
  // the record, so `convert` leaves it where the copy has it. Elsewhere it is a difference. A copy that carries it on its own root never gets
  // here: it is `marks without a state` (UI-WEB-419).
  const closedSpan = (g, si, ce, mode) => (
    (mode === 'match' || mode === 'infer') && g.marks.slotOf.has(si) ? spanOf(ce, CLOSED) : undefined
  );

  // UI-WEB-414: the list of the owned root tags when the node `si` of the sample side is a place of one, else null. The root of the sample of an
  // element that lists tags is one in a match or an infer walk; a nested root outside every fill whose element lists tags (UI-WEB-412) is one
  // in the walk through a nested instance. What lies in the default content of a slot (strict) or in a fill (plain) is compared as written.
  function tagPlaceOf(g, si, walkMode) {
    if (si === 0 && (walkMode === 'match' || walkMode === 'infer')) return g.marks.rootTags.length > 0 ? g.marks.rootTags : null;
    if (walkMode === 'nested' && g.marks.tagSet.has(si)) return g.marks.tagSet.get(si);
    return null;
  }
  // Whether the nested root `a` of the sample may stand for the node `b` of the copy at a child position: the same tag name, or a place of an
  // owned root tag where the copy holds the same element, whatever its tag: the walk of the node judges the tag against the list (`root tag`
  // when it is outside) and the rest of the node, so a bad tag is no difference that could be marked as a slot.
  // UI-WEB-488: the node of a node slot of the sample is the place of one element of the copy, whatever its tag.
  const isNodeSlotAt = (g, si) => g.marks.nodeSlotOf !== undefined && g.marks.nodeSlotOf.has(si);
  const sameNameAt = (g, a, b, mode) => g.S.els[a].name === g.C.els[b].name
    || ((mode === 'match' || mode === 'infer') && isNodeSlotAt(g, a))
    || ((mode === 'nested' || mode === 'match' || mode === 'infer') && g.marks.tagSet.has(a) && hasDs(g.C.els[b]) && tagIdOf(g.C.els[b].attrs.get('data-ds')) === tagIdOf(g.S.els[a].attrs.get('data-ds')));

  // UI-WEB-481, UI-WEB-484: records the edits that write the attributes of the start tag of the copy `ce` in the order of `exTag`, the start tag
  // the expansion writes. The attributes take the places of the new order: each place (from the start of an attribute to the end of its value)
  // is written with the attribute of the copy that stands there in the new order, so every gap of whitespace stays where the copy has it and
  // every value is written byte for byte. An attribute that the expansion does not hold in that tag (a record that is no difference,
  // UI-WEB-442) keeps its place. Returns whether the class edit of the root is among the writes.
  function recordOrder(g, ce, exTag, classEdit) {
    const { C } = g;
    let ex;
    try { ex = markup.elements(exTag)[0]; } catch (e) { if (e instanceof markup.ParseError) return false; throw e; }
    if (ex === undefined) return false;
    const rank = new Map(ex.spans.map((x, i) => [x.name, i]));
    // The expansion writes the closed-slot attribute after the records it writes at the node, so where the tag of the expansion does not hold it
    // yet (the sample leaves it to the instance) it is the last attribute (UI-WEB-404, UI-WEB-481).
    if (!rank.has(CLOSED)) rank.set(CLOSED, ex.spans.length);
    if (!rank.has(OPEN)) rank.set(OPEN, ex.spans.length);
    const places = ce.spans.map((x, i) => i).filter((i) => rank.has(ce.spans[i].name));
    const wanted = places.slice().sort((p, q) => rank.get(ce.spans[p].name) - rank.get(ce.spans[q].name));
    if (places.every((p, i) => p === wanted[i])) return false;
    const textOf = (x) => (classEdit !== null && classEdit.start >= x.start && classEdit.end <= x.end
      ? C.text.slice(x.start, classEdit.start) + classEdit.insert + C.text.slice(classEdit.end, x.end)
      : C.text.slice(x.start, x.end));
    const list = places.map((p, i) => ({ start: ce.spans[p].start, end: ce.spans[p].end, insert: textOf(ce.spans[wanted[i]]) }));
    g.rec.order.push({ ci: ce.index, edits: list });
    return classEdit !== null;
  }

  // The start tags of the pair: equal to the start tag of the expansion, the overridable attribute values aside. Returns {diff} or {}.
  function tagCompare(g, si, ci, mode, tagList) {
    const { S, C } = g;
    const se = S.els[si];
    const ce = C.els[ci];
    const real = mode === 'match' || mode === 'infer';
    // UI-WEB-414: the tag of the copy at a place of an owned root tag is the tag the expansion writes, when the list holds it as written
    // (and the copy is void exactly where the sample is, so that no end tag goes missing); any other tag is no match, at the place `root tag`.
    let tagEdit = null;
    if (tagList !== null) {
      const written = startName(C.text, ce);
      if (!tagList.includes(written) || (se.void === true) !== (ce.void === true)) return { diff: { off: ce.start, place: 'root tag' } };
      tagEdit = { start: se.start + 1, end: nameEnd(S.text, se), insert: written };
    }
    const isRoot = si === 0 && real;
    // UI-WEB-523: a `template` of the sample that carries a `data-ds-slot` and is no template slot is plain markup, written into every instance as it stands,
    // its attribute included, so it is compared as written.
    const inert = se.name === 'template' && !hasDs(se) && se.attrs.has('data-ds-slot') && !g.marks.tplSlots.has(si);
    const attrEntry = new Map();
    for (const x of real ? entriesAt(g, si) : []) {
      const at = x.indexOf('@');
      if (at >= 0) attrEntry.set(x.slice(at + 1), x);
    }
    // UI-WEB-199: an attribute both hold with another value is a candidate mark; so is one that the copy holds and the sample lacks
    // (UI-WEB-468), an optional attribute, which the expected tag then carries at the end of the start tag (UI-WEB-465).
    const cands = [];
    if (mode === 'infer') {
      for (const a of ATTRS) {
        if (attrEntry.has(a)) continue;
        const s = spanOf(se, a);
        const c = spanOf(ce, a);
        if (c === undefined) continue;
        // An attribute that a state of the element holds at this node is that state's change or an ordinary text mark, never optional (UI-WEB-468).
        if (s === undefined) { if (g.heldBy === undefined || !g.heldBy(si, a)) cands.push(a); } else if (S.text.slice(s.start, s.end) !== C.text.slice(c.start, c.end)) cands.push(a);
      }
    }
    const edits = tagEdit === null ? [] : [tagEdit];
    let classEdit = null;
    let rootPoint = -1;
    if (isRoot) {
      const r = rootParents(g, se, ce);
      if (!r.ok) return { diff: { off: r.off, place: rootClassPlace(g, se, ce) } };
      g.rec.P = r.P;
      classEdit = r.edit || null;
      const re = rootEdits(S.text, se, r.P.join(' '));
      rootPoint = re.point;
      edits.push(...re.edits);
      if (re.classTail !== '') edits.push({ start: re.point, end: re.point, insert: re.classTail });
    } else if (mode === 'plain' && g.nodeDefault === si) {
      // UI-WEB-488: the default node of a node slot as the expansion writes it, without the record of the slot.
      const s = spanOf(se, 'data-ds-slot');
      if (s !== undefined) edits.push(removal(S.text, se, s));
    }
    // The expansion carries no `data-ds-text-inline` (UI-WEB-658); a root loses it in `rootEdits`.
    const inlineSpan = isRoot ? undefined : spanOf(se, markup.INLINE);
    if (inlineSpan !== undefined) edits.push(removal(S.text, se, inlineSpan));
    if (!isRoot && mode !== 'plain' && !inert && !(real && g.marks.through.has(si))) {
      // The record at a passed-through node is the nested instance's own and stays in every expansion (UI-WEB-331, UI-WEB-332).
      for (const name of ['data-ds-text', 'data-ds-slot']) {
        const s = spanOf(se, name);
        if (s !== undefined) edits.push(removal(S.text, se, s));
      }
    }
    const overridden = [];
    // The optional attributes (UI-WEB-464) that the copy carries, as it writes them, in the order of the entries (UI-WEB-465).
    let optional = '';
    for (const a of [...attrEntry.keys(), ...cands]) {
      const s = spanOf(se, a);
      const c = spanOf(ce, a);
      if (s === undefined) {
        if (c !== undefined) {
          optional += ` ${C.text.slice(c.start, c.end)}`;
          if (attrEntry.has(a)) overridden.push(attrEntry.get(a));
        }
        continue;
      }
      if (c === undefined) continue;
      const ct = C.text.slice(c.start, c.end);
      if (S.text.slice(s.start, s.end) === ct) continue;
      edits.push({ start: s.start, end: s.end, insert: ct });
      if (attrEntry.has(a)) overridden.push(attrEntry.get(a));
    }
    // UI-WEB-254: an attribute that the sample declares owned is a place the copy may differ at, by value or by presence. The expected tag
    // is the one the expansion writes for the copy as it carries the attribute (UI-WEB-252, without the record the copy has not got yet):
    // the copy's own attribute at the place of the sample's, or nothing; a carried name the sample lacks at the place of the mark (the
    // end of the start tag for a root, after the records `refresh` writes).
    const decl = real ? ownedAt(g, si) : undefined;
    // UI-WEB-455: at an owned place of a nested root the copy may already hold the record that its nested instance has there, listing the names it
    // carries (the expansion writes that record, UI-WEB-453): `withRecord` is the start tag the expansion writes for the copy as it stands then.
    let ownedPush = null;
    let withRecord = null;
    if (decl !== undefined) {
      const carried = [];
      let adds = '';
      for (const n of decl) {
        const s = spanOf(se, n);
        const c = spanOf(ce, n);
        if (c !== undefined) carried.push(n);
        if (s !== undefined) edits.push(c === undefined ? removal(S.text, se, s) : { start: s.start, end: s.end, insert: C.text.slice(c.start, c.end) });
        else if (c !== undefined) adds += ` ${C.text.slice(c.start, c.end)}`;
      }
      if (isRoot) {
        if (adds !== '') edits.push({ start: rootPoint, end: rootPoint, insert: adds });
      } else {
        const as = spanOf(se, 'data-ds-attr');
        const r = removal(S.text, se, as);
        // The record at a mark inside a closed fill is written back by the expansion with the names the instance carries (UI-WEB-443); at
        // the own markup of the element the copy has no record yet.
        let record = closedMark(g, si) !== undefined && carried.length > 0 ? ` data-ds-attr="${carried.join(' ')}"` : '';
        // A mark of an own fill keeps the names of its record that are no mark, as the sample writes them (UI-WEB-472, UI-WEB-474).
        if (closedMark(g, si) !== undefined && closedMark(g, si).listed !== undefined) {
          const kept = closedMark(g, si).listed.filter((n) => !decl.includes(n) || carried.includes(n));
          record = kept.length > 0 ? ` data-ds-attr="${kept.join(' ')}"` : '';
        }
        // A closed node that is also an owned place of a nested root (UI-WEB-442, UI-WEB-455): the expansion writes the record there as it does at
        // every nested place, with the names of the sample that are no place kept (UI-WEB-456); the closed-node handling below drops it from both
        // sides when the copy holds it as written, and writes it with the instance when the copy lacks it.
        const nestedHere = g.marks.nestedOwned.has(si);
        const closedHere = spanOf(se, CLOSED) !== undefined || spanOf(se, OPEN) !== undefined;
        if (nestedHere && closedHere) {
          const listed = tokens(se.attrs.get('data-ds-attr')).filter((n) => !decl.includes(n) || carried.includes(n));
          record = listed.length > 0 ? ` data-ds-attr="${listed.join(' ')}"` : '';
        }
        const edit = { start: r.start, end: r.end, insert: record + adds };
        edits.push(edit);
        if (nestedHere && carried.length > 0 && !closedHere) {
          withRecord = { edit, with: { start: r.start, end: r.end, insert: `${S.text.slice(r.start, as.start)}data-ds-attr="${carried.join(' ')}"${adds}` } };
        }
      }
      // `hasRecord`: the record needs no write of its own, where the closed-node handling writes the whole tag with the record.
      if (mode === 'match' && carried.length > 0) ownedPush = { si, names: carried, hasRecord: !isRoot && g.marks.nestedOwned.has(si) && (spanOf(se, CLOSED) !== undefined || spanOf(se, OPEN) !== undefined) };
    }
    if (optional !== '') {
      // After the last attribute of the start tag of the sample, so after everything the expansion writes there: the records and the owned
      // attributes (a root takes them at `rootPoint`, behind the edits pushed above, which the stable order of the edits keeps).
      const point = isRoot ? rootPoint : se.spans.reduce((hi, x) => Math.max(hi, x.end), nameEnd(S.text, se));
      edits.push({ start: point, end: point, insert: optional });
    }
    const base = se.start;
    const applyTo = (list) => markup.applyEdits(S.text.slice(se.start, se.tagEnd), list.map((e) => ({ start: e.start - base, end: e.end - base, insert: e.insert })));
    const expected = applyTo(edits);
    let cTag = C.text.slice(ce.start, ce.tagEnd);
    // The copy of a set is compared with its root classes in the order of the composition, the order that is written (UI-WEB-233). A copy that fills a node
    // slot of the instance around it is compared as if the record of the slot were not on it (UI-WEB-486).
    const cEdits = [];
    if (classEdit !== null) cEdits.push({ start: classEdit.start - ce.start, end: classEdit.end - ce.start, insert: classEdit.insert });
    if (isRoot && g.selfSlot) {
      const ss = spanOf(ce, g.selfSlot);
      if (ss !== undefined) { const r = removal(C.text, ce, ss); cEdits.push({ start: r.start - ce.start, end: r.end - ce.start, insert: '' }); }
    }
    if (cEdits.length > 0) cTag = markup.applyEdits(cTag, cEdits);
    const closed = closedSpan(g, si, ce, mode);
    const cutC = [];
    if (closed !== undefined) cutC.push(closed);
    // UI-WEB-459: the records `data-ds-text`, `data-ds-slot` and `data-ds-attr` that the expansion writes at an inner node are not required of
    // the copy, and a copy may hold them: they are compared as if the copy did not hold them. The copy's record is left out of its tag here and
    // checked against the one the expansion writes once the walk of the node knows its overrides and fills (`recordsDiffer`). A node of
    // a closed slot and a passed-through node have their own rules for the records (UI-WEB-442, UI-WEB-443, UI-WEB-331).
    if (real && !isRoot && !inert && !g.marks.through.has(si) && spanOf(se, CLOSED) === undefined && spanOf(se, OPEN) === undefined && closedMark(g, si) === undefined) {
      for (const name of ['data-ds-text', 'data-ds-slot', 'data-ds-attr']) {
        const held = spanOf(ce, name);
        if (held === undefined || spanOf(se, name) === undefined) continue;
        // The sample's record is the declaration of the owned names of the node (`decl`), and a node of a nested root that passes names through is a
        // passed-through node, left out above: no further case of the record is left to compare as it was.
        cutC.push(held);
        if (mode === 'match') g.rec.held.push({ si, ci, name, span: held });
      }
    }
    if (cutC.length > 0) {
      cTag = markup.applyEdits(cTag, cutC.map((s) => { const r = removal(C.text, ce, s); return { start: r.start - ce.start, end: r.end - ce.start, insert: '' }; }));
    }
    // UI-WEB-442, UI-WEB-443: at the closed node and at a mark inside its fill the expansion writes the attribute and the records of the
    // nested instances, which a copy need not hold: they are no difference when the copy lacks them or holds them as written, and the
    // instance gets the tag the expansion writes.
    let cmpExpected = expected;
    let cmpTag = cTag;
    if (mode !== 'strict' && !isRoot && (spanOf(se, CLOSED) !== undefined || spanOf(se, OPEN) !== undefined || (real && closedMark(g, si) !== undefined))) {
      const dropped = dropRecords(expected, cTag);
      if (dropped !== null) {
        cmpExpected = dropped.expected;
        cmpTag = dropped.tag;
        if (mode !== 'infer' && dropped.missing) {
          if (g.rec.closedFix === undefined) g.rec.closedFix = [];
          g.rec.closedFix.push({ ci, text: expected });
        }
      }
    }
    // Equal as written (whitespace aside), or equal as a set of attributes (UI-WEB-479): the second is the copy that `convert` writes in the
    // order of the expansion (UI-WEB-481). A copy that equals as written is never rewritten, so the copies that converted before
    // convert to the same bytes (UI-WEB-482).
    const sameWritten = (x, y) => x === y || spaced(x, true) === spaced(y, true);
    const sameSet = (x, y) => x === y || spaced(x) === spaced(y);
    // `orderBy` is the start tag whose order the copy takes, with the records the expansion writes at a closed node: those are no part of the
    // comparison, but their place is an order like any other (UI-WEB-404, UI-WEB-481).
    let orderBy = expected;
    let reorder = false;
    if (!sameWritten(cmpExpected, cmpTag)) {
      // The copy holds a record of its own at a nested place: it stands as the expansion writes it, or the copy differs there (UI-WEB-455).
      const recorded = withRecord === null ? null : applyTo(edits.map((x) => (x === withRecord.edit ? withRecord.with : x)));
      if (recorded !== null && sameWritten(recorded, cmpTag)) {
        if (ownedPush !== null) ownedPush.hasRecord = true;
      } else if (sameSet(cmpExpected, cmpTag)) {
        reorder = true;
      } else if (recorded !== null && sameSet(recorded, cmpTag)) {
        reorder = true;
        orderBy = recorded;
        if (ownedPush !== null) ownedPush.hasRecord = true;
      } else {
        return { diff: tagDiff(recorded !== null && spanOf(ce, 'data-ds-attr') !== undefined ? recorded : cmpExpected, cmpTag, ce, isRoot ? () => rootClassPlace(g, se, ce) : null) };
      }
    }
    // UI-WEB-481: the start tag of the copy takes the order of the attributes of the expansion; the class value of a copy of several states is
    // part of the same write, so it is not written twice.
    let orderWritesClass = false;
    // The records the expansion writes at a closed node are no part of the comparison (dropRecords), but their place is an order like any other.
    if (mode !== 'infer' && (reorder || cmpExpected !== expected || closed !== undefined)) orderWritesClass = recordOrder(g, ce, orderBy, classEdit);
    if (ownedPush !== null) g.rec.owned.push(ownedPush);
    if (mode === 'match' && classEdit !== null && !orderWritesClass) g.rec.classEdit = classEdit;
    if (mode === 'match') for (const entry of overridden) g.rec.overrides.push({ si, entry });
    if (mode === 'infer') for (const a of cands) g.places.push({ kind: 'attr', si, attr: a });
    return {};
  }

  // UI-WEB-459: the records that the copy holds at the node `si` (left out of its tag by `tagCompare`) are those the expansion writes there for
  // this copy, in the form `copyEdits` writes them: the overridden entries of the marks, the name of the fill, the carried owned names. A record
  // that differs is a difference at that record, the place `attribute <name>`; null when every held record is as written.
  function recordsDiffer(g, si, ce) {
    const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    for (const h of g.rec.held) {
      if (h.si !== si) continue;
      const have = ce.attrs.get(h.name) || '';
      let written = null;
      if (h.name === 'data-ds-text') {
        const mine = new Set(g.rec.overrides.filter((o) => o.si === si).map((o) => o.entry));
        const entries = (g.marks.entriesOf.get(si) || []).filter((x) => mine.has(x));
        written = entries.length > 0 ? entries : null;
      } else if (h.name === 'data-ds-slot') {
        const fill = g.rec.fills.find((x) => x.si === si);
        written = fill === undefined ? null : [fill.name];
      } else {
        const owned = g.rec.owned.find((x) => x.si === si);
        written = owned === undefined ? null : owned.names;
      }
      if (written === null || !same(tokens(have), written)) return { off: h.span.start, place: `attribute ${h.name}` };
    }
    return null;
  }

  // UI-WEB-517: the children of a sample node with the template slots that the copy leaves empty set aside. A template slot stands for one element of the
  // copy, whatever its tag, or for nothing, and the expansion with no fill removes the template with the whitespace before it (UI-WEB-514), so the sample side
  // loses the node and the end of the text before it; the text around it is then one text, trimmed at the ends of the children as `nodesOf` trims them.
  // Which slots are empty follows from the number of children: one fewer on the copy side per empty slot. Where that leaves a choice (several slots in one
  // list and fewer empty ones than slots) the choice is the assignment whose walk of the children matches the copy (`trial`), in the order of the slots, so the
  // tag of a filler never decides it (a filler may bear the tag of the fixed sibling after it). In the default content of a content slot (`strict`) the
  // slot is never filled, so it is always empty.
  function tplAdjust(g, sk, ck, childMode, pre, trial, gapAfter) {
    if (g.marks.tplSlots === undefined || g.marks.tplSlots.size === 0 || childMode === 'plain') return sk;
    const at = [];
    sk.forEach((n, j) => { if (n.k === 'e' && g.marks.tplSlots.has(n.idx)) at.push(j); });
    if (at.length === 0) return sk;
    // The whitespace that stays after a slot that is removed, up to the next element or the end tag: no node of the children (it is set aside as insignificant),
    // but a byte of the expansion, so it follows the text before the slot, which is where the removal leaves it (UI-WEB-514).
    const gap = (j) => (j + 1 < sk.length && sk[j + 1].k === 't' ? '' : gapAfter(sk[j].idx));
    const build = (empty) => {
      if (empty.size === 0) return sk;
      const out = [];
      for (let j = 0; j < sk.length; j++) {
        if (!empty.has(j)) { out.push(sk[j]); continue; }
        const prev = out[out.length - 1];
        if (prev !== undefined && prev.k === 't') {
          let n = prev.s.length;
          while (n > 0 && isWsChar(prev.s[n - 1])) n--;
          out[out.length - 1] = { k: 't', s: prev.s.slice(0, n) + gap(j), off: prev.off };
        }
      }
      // The texts that now touch are one text.
      const merged = [];
      for (const n of out) {
        const last = merged[merged.length - 1];
        if (n.k === 't' && last !== undefined && last.k === 't') merged[merged.length - 1] = { k: 't', s: last.s + n.s, off: last.off };
        else merged.push(n);
      }
      if (!pre) {
        if (merged.length > 0 && merged[0].k === 't') {
          let l = 0;
          while (l < merged[0].s.length && isWsChar(merged[0].s[l])) l++;
          merged[0] = { k: 't', s: merged[0].s.slice(l), off: merged[0].off + l };
        }
        const last = merged.length - 1;
        if (last >= 0 && merged[last].k === 't') {
          let n = merged[last].s.length;
          while (n > 0 && isWsChar(merged[last].s[n - 1])) n--;
          merged[last] = { k: 't', s: merged[last].s.slice(0, n), off: merged[last].off };
        }
      }
      return merged.filter((n) => n.k === 'e' || n.s !== '');
    };
    const extra = sk.length - ck.length;
    if (childMode === 'strict') return build(new Set(at));
    if (extra <= 0) return sk;
    // The slots that stand and the slots that are empty are chosen left to right, the sample's children against the copy's. The children are the nodes that are
    // no slot and the chains of slots that stand side by side: the slots of a chain take no position and the elements of the copy at the chain are in order, so
    // what a chain does to the text around it depends on how many of its slots stand and on whether the first one does (an empty slot trims the whitespace at
    // the end of the text before it), never on which of the others. A text is judged as `build` writes it: the text before an empty slot loses the whitespace
    // at its end, the texts that an empty chain leaves side by side are one text, the texts at the ends of the list are trimmed at the ends, and a text that is
    // empty is no node. `solve` and `run` (a run of text still open) tell whether the children from an item match the copy's from a position; the states
    // are the item, the position of the copy and the open text (fixed by the item where the run begins), so the work is polynomial, and each pair of nodes is walked once.
    const m = ck.length;
    const items = [];
    for (let j = 0; j < sk.length; j++) {
      const slot = sk[j].k === 'e' && g.marks.tplSlots.has(sk[j].idx);
      const last = items[items.length - 1];
      if (slot && last !== undefined && last.chain) last.slots.push(j);
      else if (slot) items.push({ chain: true, slots: [j] });
      else items.push({ chain: false, j });
    }
    const wsEnd = (t) => { let k = t.length; while (k > 0 && isWsChar(t[k - 1])) k--; return t.slice(0, k); };
    const wsStart = (t) => { let k = 0; while (k < t.length && isWsChar(t[k])) k++; return t.slice(k); };
    const elementsAt = (c, f) => { if (c + f > m) return false; for (let q = 0; q < f; q++) if (ck[c + q].k !== 'e') return false; return true; };
    // The slots of a chain that stand when `f` of them do and the first `e` are empty: the slot after those, and the last ones of the rest.
    const standOf = (slots, e, f) => (f === 0 ? [] : [slots[e], ...slots.slice(slots.length - (f - 1))].slice(0, f));
    // The position of the copy after the text `t` at `c`, or -1 when it does not match; a text that is empty takes no node.
    const flush = (t, c) => {
      let e = t;
      if (!pre) {
        if (c === 0) e = wsStart(e);
        if (c === m - 1) e = wsEnd(e);
      }
      if (e === '') return c;
      return c < m && ck[c].k === 't' && ck[c].s === e ? c + 1 : -1;
    };
    const memo = new Map();
    const trail = [];
    let furthest = { i: -1, c: -1, trail: [] };
    // The furthest item reached, and at it the most of the copy used: the slots that stand there are the ones the copy has elements for.
    const seen = (i, c) => { if (i > furthest.i || (i === furthest.i && c > furthest.c)) furthest = { i, c, trail: trail.slice() }; };
    const via = (dec, fn) => { trail.push(dec); const r = fn(); trail.pop(); return r; };
    const solve = (i, c) => {
      const key = `s|${i}|${c}`;
      if (memo.has(key)) return memo.get(key);
      memo.set(key, null);
      seen(i, c);
      let res = null;
      if (i === items.length) res = c === m ? [] : null;
      else if (items[i].chain) {
        const L = items[i].slots.length;
        for (let f = 0; f <= L && res === null; f++) {
          if (!elementsAt(c, f)) break;
          // Nothing before the chain to trim: the slots that stand are the last ones, and all of them when they all do.
          const dec = { slots: items[i].slots, stand: standOf(items[i].slots, L - f, f) };
          const r = via(dec, () => solve(i + 1, c + f));
          if (r !== null) res = [dec, ...r];
        }
      } else if (sk[items[i].j].k === 't') res = run(i, c, sk[items[i].j].s);
      else if (c < m && ck[c].k === 'e' && trial([sk[items[i].j]], [ck[c]])) res = solve(i + 1, c + 1);
      memo.set(key, res);
      return res;
    };
    // The text `acc` that begins at item `i` (or went on from the items before it) is compared when the run ends: at an element, at the end, at a chain with a
    // slot that stands, or at a chain whose slots are all empty and that no text follows.
    const run = (i, c, acc) => {
      const key = `r|${i}|${c}|${acc}`;
      if (memo.has(key)) return memo.get(key);
      memo.set(key, null);
      seen(i, c);
      let res = null;
      const after = items[i + 1];
      if (after === undefined || !after.chain) {
        const c3 = flush(acc, c);
        if (c3 >= 0) res = solve(i + 1, c3);
      } else {
        const L = after.slots.length;
        const empty = { slots: after.slots, stand: [] };
        const joined = items[i + 2];
        // The text before the chain with the first `e` slots empty: the whitespace at its end goes, what stays after the last empty slot follows it.
        const trimmed = (e) => (e === 0 ? acc : wsEnd(acc) + gap(after.slots[e - 1]));
        if (joined !== undefined && !joined.chain && sk[joined.j].k === 't') {
          const r = via(empty, () => run(i + 2, c, wsEnd(acc) + sk[joined.j].s));
          if (r !== null) res = [empty, ...r];
        } else {
          const c3 = flush(trimmed(L), c);
          const r = c3 < 0 ? null : via(empty, () => solve(i + 2, c3));
          if (r !== null) res = [empty, ...r];
        }
        for (let f = 1; f <= L && res === null; f++) {
          for (let e = L - f; e >= 0 && res === null; e--) {
            const c3 = flush(trimmed(e), c);
            if (c3 < 0 || !elementsAt(c3, f)) continue;
            const dec = { slots: after.slots, stand: standOf(after.slots, e, f) };
            const r = via(dec, () => solve(i + 2, c3 + f));
            if (r !== null) res = [dec, ...r];
          }
        }
      }
      memo.set(key, res);
      return res;
    };
    const emptyOf = (decs) => {
      const empty = new Set();
      for (const d of decs) for (const x of d.slots) if (!d.stand.includes(x)) empty.add(x);
      return empty;
    };
    const found = solve(0, 0);
    // No choice matches: the choice that matches the most of the sample, so the walk that follows names the first difference the copy has.
    return build(emptyOf(found !== null ? found : furthest.trail));
  }

  const nodeOff = (C, n) => (n.k === 'e' ? C.els[n.idx].start : n.off);
  const nodeWhat = (side, n) => (n.k === 'e' ? `element ${side.els[n.idx].name}` : 'text');

  // The children of a pair, in the modes that return the first difference.
  function pairChildren(g, sk, ck, mode, pre, ci) {
    const { S, C } = g;
    // UI-WEB-495: the children of a nested instance that hold a node slot of an own fill: a difference among them is at the place of the node slot, and
    // `atNode` tells the inference that it is no place to infer a slot mark at the parent (UI-WEB-488, UI-WEB-198, UI-WEB-200).
    const atNode = mode === 'nested' && sk.some((n) => n.k === 'e' && isNodeSlotAt(g, n.idx)) ? { atNode: true } : {};
    for (let i = 0; i < Math.max(sk.length, ck.length); i++) {
      const a = sk[i];
      const b = ck[i];
      if (b === undefined) return { off: C.els[ci].closeStart, place: nodeWhat(S, a), ...atNode };
      if (a === undefined) return { off: nodeOff(C, b), place: nodeWhat(C, b), ...atNode };
      if (a.k !== b.k) return { off: nodeOff(C, b), place: nodeWhat(C, b), ...atNode };
      if (a.k === 't') {
        if (a.s !== b.s) return { off: b.off + firstDiffAt(a.s, b.s), place: 'text', ...atNode };
        continue;
      }
      const sa = S.els[a.idx];
      const cb = C.els[b.idx];
      // UI-WEB-495: a node slot inside an own fill stands in the walk through the nested instance, and is matched there as one outside every fill.
      if ((mode === 'match' || mode === 'nested') && isNodeSlotAt(g, a.idx)) {
        // UI-WEB-488: the element of the copy at the place of the nested node is the fill, unless it is the default node as the expansion writes it.
        g.nodeDefault = a.idx;
        // UI-WEB-517: the one element at a template slot is always its fill, the template having no default node to equal.
        const same = !g.marks.tplSlots.has(a.idx) && cb.name === sa.name && walkEl(g, a.idx, b.idx, 'plain', pre) === null;
        g.nodeDefault = -1;
        if (!same) (g.rec.nodeFills = g.rec.nodeFills || []).push({ si: a.idx, ci: b.idx, name: g.marks.nodeSlotOf.get(a.idx) });
        continue;
      }
      if (!sameNameAt(g, a.idx, b.idx, mode)) return { off: cb.start, place: `element ${cb.name}`, ...atNode };
      // A nested instance is walked as plain, except that the marks passing through it are honoured when the walk is a match (UI-WEB-197).
      const d = walkEl(g, a.idx, b.idx, mode === 'nested' || (mode === 'match' && hasDs(sa)) ? 'nested' : (mode === 'plain' || hasDs(sa) ? 'plain' : mode), pre);
      if (d !== null) return d;
    }
    return null;
  }

  const sameShape = (g, sk, ck) => sk.length === ck.length && sk.every((a, i) => {
    const b = ck[i];
    return a.k === b.k && (a.k === 't' || sameNameAt(g, a.idx, b.idx, 'infer'));
  });

  // The children of a pair in the infer mode: where they are not paired, or a text differs, the place is recorded (UI-WEB-199, 200, 201).
  function inferChildren(g, sk, ck, pre, si, ci) {
    const { S, C } = g;
    let paired = sameShape(g, sk, ck);
    if (paired) {
      // A nested instance in the sample is one child: one that differs from the copy's makes the child list differ (UI-WEB-200), except at a
      // mark that passes through it, which is a mark already and so no place to infer (UI-WEB-198, UI-WEB-330): the same walk as the match, or
      // the result would depend on which file was converted first.
      for (let i = 0; i < sk.length && paired; i++) {
        if (sk[i].k !== 'e' || !hasDs(S.els[sk[i].idx]) || isNodeSlotAt(g, sk[i].idx)) continue;
        const nd = walkEl(g, sk[i].idx, ck[i].idx, 'nested', pre);
        // A root tag outside the list (UI-WEB-414) is the copy's own difference, never a place for a slot mark: the copy is not matched.
        if (nd !== null && (nd.place === 'root tag' || nd.atNode === true)) return nd;
        if (nd !== null) paired = false;
      }
    }
    if (paired) {
      for (let i = 0; i < sk.length; i++) {
        if (sk[i].k === 't') {
          if (sk[i].s !== ck[i].s) g.places.push({ kind: sk.length > 1 ? 'mixed' : (isPlainText(sk[i].s) && isPlainText(ck[i].s) ? 'text' : 'children'), si });
        } else if (!hasDs(S.els[sk[i].idx]) && !isNodeSlotAt(g, sk[i].idx)) {
          const d = walkEl(g, sk[i].idx, ck[i].idx, 'infer', pre);
          if (d !== null) return d;
        }
      }
      return null;
    }
    // UI-WEB-488: the place of a node slot is never inferred, neither as a text nor as a content slot of the parent (UI-WEB-198, UI-WEB-200): a copy whose
    // children do not pair with a node slot among them differs there, at the place the match walk names.
    if (sk.some((n) => n.k === 'e' && isNodeSlotAt(g, n.idx))) return pairChildren(g, sk, ck, 'match', pre, ci);
    let kind = 'children';
    if (sk.length === 0 && ck.length === 1 && ck[0].k === 't') kind = isPlainText(ck[0].s) ? 'emptytext' : 'children';
    else if (sk.length === 1 && sk[0].k === 't' && ck.every((n) => n.k === 't')) kind = isPlainText(sk[0].s) && ck.every((n) => isPlainText(n.s)) ? 'text' : 'children';
    g.places.push({ kind, si });
    return null;
  }

  function walkEl(g, si, ci, walkMode, pre) {
    const { S, C } = g;
    const se = S.els[si];
    const ce = C.els[ci];
    // `mode` is how this node is judged, `walkMode` how the nodes below it are: a passed-through node of a nested instance is judged as in
    // a match and the nodes below it stay in the nested walk.
    const mode = walkMode === 'nested' ? (g.marks.through.has(si) || g.marks.plainSlots.has(si) ? 'match' : 'plain') : walkMode;
    const real = mode === 'match' || mode === 'infer';
    const tagList = tagPlaceOf(g, si, walkMode);
    const t = tagCompare(g, si, ci, mode, tagList);
    if (t.diff !== undefined) return t.diff;
    if (mode === 'match') g.rec.pairs.set(si, ci);
    const inPre = pre || PRE.has(se.name);
    const ck = nodesOf(C, ci, inPre);
    const slot = real ? slotAt(g, si) : undefined;
    const childMode = slot !== undefined ? 'strict' : walkMode === 'infer' || mode === 'infer' ? 'infer' : walkMode;
    // Whether the children `cand` of the sample match those of the copy, walked on a copy of the state of the walk that writes nothing into it.
    const trial = (cand, cks = ck) => {
      const g2 = { ...g, rec: { P: [], overrides: [], fills: [], owned: [], order: [], held: [], pairs: new Map() }, places: g.places === null ? null : [] };
      const d = childMode === 'infer' ? inferChildren(g2, cand, cks, inPre, si, ci) : pairChildren(g2, cand, cks, walkMode, inPre, ci);
      return d === null && (g2.places === null || g2.places.length === 0);
    };
    // The whitespace after the element `idx` of the sample up to the next child element or the end tag of `si`.
    const gapAfter = (idx) => {
      const kids = kidsOf(S)[si];
      const nxt = kids[kids.indexOf(idx) + 1];
      return S.text.slice(S.els[idx].end, nxt === undefined ? S.els[si].closeStart : S.els[nxt].start);
    };
    const sk = tplAdjust(g, nodesOf(S, si, inPre), ck, childMode, inPre, trial, gapAfter);
    const textEntry = real ? entriesAt(g, si).find((x) => !x.includes('@')) : undefined;
    let d = null;
    if (slot !== undefined) {
      // A marked slot takes any content; a content equal to the default is recorded as nothing (UI-WEB-176).
      // A copy that carries the attribute at the slot is a fill whatever its content: the record the instance needs for it comes with it.
      if (mode === 'match') {
        // The default content that the copy equals is the expansion's, so it is written in its order too; a fill is the copy's own and stays as written.
        const kept = g.rec.order.length;
        const keptFix = (g.rec.closedFix || []).length;
        if (pairChildren(g, sk, ck, 'strict', inPre, ci) !== null || closedSpan(g, si, ce, mode) !== undefined) {
          g.rec.order.length = kept;
          if (g.rec.closedFix !== undefined) g.rec.closedFix.length = keptFix;
          g.rec.fills.push({ si, name: slot });
        }
      }
    } else if (textEntry !== undefined && markup.inlineName(se) === textEntry && (ck.some((n) => n.k === 'e' || !isPlainText(n.s)) || sk.some((n) => n.k === 'e' || !isPlainText(n.s)))) {
      // UI-WEB-664: markup on either side at an inline text. The copy's is its own where it is phrasing content, and it is the value of the entry
      // unless it equals the default.
      const bad = markup.inlineRefused(C.els, ci);
      if (bad >= 0) return { off: C.els[bad].start, place: `element ${C.els[bad].name}` };
      const content = (side, e) => (inPre ? side.text.slice(e.tagEnd, e.closeStart) : markup.htmlTrim(side.text.slice(e.tagEnd, e.closeStart)));
      if (mode === 'match' && content(S, se) !== content(C, ce)) g.rec.overrides.push({ si, entry: textEntry });
    } else if (textEntry !== undefined) {
      const firstEl = ck.find((n) => n.k === 'e');
      if (firstEl !== undefined) return { off: C.els[firstEl.idx].start, place: `element ${C.els[firstEl.idx].name}` };
      if (ck.length > 0 && !isPlainText(ck[0].s)) return { off: ck[0].off, place: 'text' };
      const st = sk.length === 0 ? '' : sk[0].s;
      const ct = ck.length === 0 ? '' : ck[0].s;
      if (st !== ct && mode === 'match') g.rec.overrides.push({ si, entry: textEntry });
    } else if (mode === 'infer') {
      d = inferChildren(g, sk, ck, inPre, si, ci);
    } else {
      d = pairChildren(g, sk, ck, walkMode, inPre, ci);
    }
    if (d !== null) return d;
    if (mode === 'match') {
      const r = recordsDiffer(g, si, ce);
      if (r !== null) return r;
    }
    // The end tag of an owned root tag is compared but for its name, which is the copy's own as written (UI-WEB-407).
    const endShell = (side, e) => {
      const span = endNameSpan(side.text, e);
      return span === null ? side.text.slice(e.closeStart, e.end) : side.text.slice(e.closeStart, span.start) + side.text.slice(span.end, e.end);
    };
    if (tagList !== null ? endShell(S, se) !== endShell(C, ce) : S.text.slice(se.closeStart, se.end) !== C.text.slice(ce.closeStart, ce.end)) return { off: ce.closeStart, place: `element ${ce.name}` };
    return null;
  }

  // ---------------------------------------------------------------------------
  // Samples
  // ---------------------------------------------------------------------------

  // The graph of the samples that embed other elements, by element ID, for the cycles (UI-WEB-209): the state of the sample takes no part
  // beyond the first step, as UI-WEB-180 reads a cycle. Built once from the files as they are before anything is marked.
  const edges = new Map();
  const edgesAll = new Map();
  for (const [id, el] of palette) {
    const all = new Set();
    for (const st of during(el.states, stateAt(id))) {
      const f = typeof st.sample === 'string' ? loadFile(st.sample) : { error: true };
      const set = new Set();
      if (!f.error) {
        const R = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
        if (R !== undefined && R.closed) {
          for (const e of f.els) if (e.start > R.start && e.start < R.end && hasDs(e) && palette.has(tagIdOf(e.attrs.get('data-ds')))) set.add(tagIdOf(e.attrs.get('data-ds')));
        }
      }
      edges.set(`${id}\0${st.name}`, set);
      for (const x of set) all.add(x);
    }
    edgesAll.set(id, all);
  }
  const reachCache = new Map();
  const reachPlus = (id) => {
    if (reachCache.has(id)) return reachCache.get(id);
    const seen = new Set();
    const todo = [...(edgesAll.get(id) || [])];
    while (todo.length > 0) {
      const x = todo.pop();
      if (seen.has(x)) continue;
      seen.add(x);
      for (const y of edgesAll.get(x) || []) todo.push(y);
    }
    reachCache.set(id, seen);
    return seen;
  };
  // Whether the expansion of the sample of `id` for `state` reaches a cycle: an element it embeds reaches `id` again or lies on a cycle.
  const reachesCycle = (id, state) => {
    for (const y of edges.get(`${id}\0${state}`) || []) {
      const r = reachPlus(y);
      if (y === id || r.has(id) || r.has(y)) return true;
    }
    return false;
  };

  // A sample whose elements nest deeper than the walk follows is no source: the finding is `sample unusable`, never a stack that runs out.
  const nestsTooDeep = (els) => {
    const d = new Int32Array(els.length);
    for (let i = 0; i < els.length; i++) {
      d[i] = els[i].parent >= 0 ? d[els[i].parent] + 1 : 1;
      if (d[i] > MAX_WALK_DEPTH) return true;
    }
    return false;
  };

  const flagged = new Set();
  const sourceCache = new Map();
  // {kind: 'ok', src, state, rel} or the reason the sample of the state is no source.
  const stateSource = (id, st) => {
    let r;
    for (const one of during([st], stateAt(id))) r = readState(id, one);
    return r;
  };
  const readState = (id, st) => {
    const key = `${id}\0${st.name}`;
    if (sourceCache.has(key)) return sourceCache.get(key);
    const src = resolveSample(id, st.name, []);
    let r;
    if (reachesCycle(id, st.name) || src.fail === 'cycle') r = { kind: 'cycle' };
    else if (src.fail === 'large') r = { kind: 'large' };
    // UI-WEB-263: the reason of an unusable sample is the text that `refresh` prints for it, and `convert` prints it after `sample unusable:`.
    else if (src.fail !== undefined && src.fileError) r = { kind: 'unusable', reason: src.reason };
    // A file that reads but that `convert` cannot work on (an element no end tag closes where a copy is cut out) is reported as EMBED-UNPARSABLE.
    else if (flagged.has(st.sample)) r = { kind: 'unusable', reason: `sample unparsable: the file ${st.sample} cannot be parsed` };
    else if (src.fail !== undefined) r = { kind: 'unusable', reason: src.reason };
    else if (!src.els.every((e) => e.closed)) r = { kind: 'unusable', reason: 'sample unparsable: an element of the sample has no end tag' };
    else if (nestsTooDeep(src.els)) r = { kind: 'unusable', reason: `the elements of the sample nest more than ${MAX_WALK_DEPTH} levels, past the bound of the walk` };
    else r = { kind: 'ok', src, state: st.name, rel: st.sample, side: { text: src.T, els: src.els } };
    sourceCache.set(key, r);
    return r;
  };

  // The file elements of the root of the sample of `id` that correspond to the elements of the resolved sample text: the elements outside
  // instance interiors, in document order on both sides (the resolved text only differs from the file inside the instances).
  function mapSample(f, id, srcEls) {
    const R = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
    if (R === undefined) return null;
    const outer = (els, lo, within) => {
      const list = [];
      let under = -1;
      for (let i = lo; i < els.length && within(els[i], i); i++) {
        if (i !== lo && els[i].start < under) continue;
        list.push(i);
        if (i !== lo && hasDs(els[i])) under = els[i].end;
      }
      return list;
    };
    const fl = outer(f.els, R.index, (e, i) => i === R.index || e.start < R.end);
    const tl = outer(srcEls, 0, () => true);
    if (fl.length !== tl.length) return null;
    const map = new Map();
    for (let k = 0; k < fl.length; k++) {
      if (f.els[fl[k]].name !== srcEls[tl[k]].name) return null;
      map.set(tl[k], fl[k]);
    }
    return map;
  }

  // ---------------------------------------------------------------------------
  // The marks of the samples (UI-WEB-198 to UI-WEB-202)
  // ---------------------------------------------------------------------------

  // The marks and places of a state sample that is no source (UI-WEB-588): the sample of the file as written, read by the rules of the marks, or
  // where it breaks one by its `data-ds-text` and `data-ds-slot` attributes alone. null where the file has no such sample that parses.
  const writtenSample = (id, st) => {
    const f = typeof st.sample === 'string' ? loadFile(st.sample) : { error: true };
    if (f.error) return null;
    const R = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
    if (R === undefined) return null;
    const T = f.text.slice(R.start, R.closed ? R.end : f.text.length);
    const els = markup.elements(T);
    let marks = readMarks(T, els, id);
    if (marks.error !== undefined) {
      marks = { texts: new Map(), slots: new Map(), slotOf: new Map(), entriesOf: new Map() };
      els.forEach((e, i) => {
        const entries = tokens(e.attrs.get('data-ds-text'));
        for (const x of entries) marks.texts.set(x, { idx: i });
        if (entries.length > 0) marks.entriesOf.set(i, entries);
        if (e.attrs.has('data-ds-slot')) {
          const name = markup.htmlTrim(e.attrs.get('data-ds-slot'));
          marks.slots.set(name, i);
          marks.slotOf.set(i, name);
        }
      });
    }
    return { kind: 'written', state: st.name, src: { T, els, marks } };
  };

  // The names of the inferred marks of one element (UI-WEB-588), for the samples of its states: `nameOf(state, si, kind, attr, hold)` is the name
  // a place of the sample of that state takes. A place that the sample of another state marks already, or that this pass has named there, takes that
  // name, the state first in the palette where they differ; else the least number whose name no sample of the element holds, so no composition has a
  // name on two nodes. `hold` false (a sample outside the scope) reserves nothing.
  function namerOf(id, pairOf) {
    // EVERY state sample holds its names and places, one that is no source too.
    const all = [];
    for (const st of during(palette.get(id).states, stateAt(id))) {
      const s = stateSource(id, st);
      const held = s.kind === 'ok' ? s : writtenSample(id, st);
      if (held !== null) all.push(held);
    }
    const used = new Set();
    for (const s of all) for (const set of [s.src.marks.texts, s.src.marks.slots, s.src.marks.nodeSlots]) if (set !== undefined) for (const k of set.keys()) used.add(k);
    const planned = new Map();
    const heldAt = (s, idx, kind, attr) => {
      const m = s.src.marks;
      const have = kind === 'slot' ? m.slotOf.get(idx)
        : (m.entriesOf.get(idx) || []).find((x) => (kind === 'text' ? !x.includes('@') : x.endsWith(`@${attr}`)));
      return have !== undefined ? have : planned.get(`${s.state}\0${idx}\0${kind}\0${attr}`);
    };
    return (state, si, kind, attr, hold) => {
      const mine = all.find((s) => s.state === state);
      let name;
      for (const o of all) {
        if (name !== undefined || o === mine) continue;
        const idx = pairOf(mine, o).get(si);
        if (idx !== undefined) name = heldAt(o, idx, kind, attr);
      }
      for (let n = 1; name === undefined; n++) {
        const made = kind === 'attr' ? `${attr}-${n}@${attr}` : `${kind}-${n}`;
        if (!used.has(made)) name = made;
      }
      if (hold) {
        used.add(name);
        planned.set(`${state}\0${si}\0${kind}\0${attr}`, name);
      }
      return name;
    };
  }

  // The marks to write for the places recorded for one sample, and the ambiguities (UI-WEB-201). `name(si, kind, attr)` gives the name of a
  // mark, or null for one that is withheld (UI-WEB-586), which is left out.
  function resolvePlaces(src, places, name) {
    const byEl = new Map();
    for (const p of places) {
      if (!byEl.has(p.si)) byEl.set(p.si, { kinds: new Set(), attrs: new Set() });
      if (p.kind === 'attr') byEl.get(p.si).attrs.add(p.attr);
      else byEl.get(p.si).kinds.add(p.kind);
    }
    // Nothing is marked below a slot, the walk never goes there (UI-WEB-200).
    const slotEls = new Set(src.marks.slots.values());
    for (const [si, e] of byEl) if (e.kinds.has('children')) slotEls.add(si);
    const below = (si) => { for (let p = src.els[si].parent; p >= 0; p = src.els[p].parent) if (slotEls.has(p)) return true; return false; };
    const out = { marks: [], ambiguous: [] };
    const mark = (si, kind, attr = '') => {
      const n = name(si, kind, attr);
      if (n !== null) out.marks.push(attr === '' ? { si, kind, name: n } : { si, kind, attr, name: n });
    };
    // The attributes to mark on the element `si`: those the sample holds, in its order, then the optional ones (UI-WEB-468) in the order of
    // `ATTRS`, the order in which `tagCompare` expects a copy to carry them behind the entries that stand.
    const attrsOf = (si, e) => {
      const el = src.els[si];
      return [...el.spans.map((x) => x.name).filter((n) => e.attrs.has(n)), ...[...ATTRS].filter((n) => e.attrs.has(n) && spanOf(el, n) === undefined)];
    };
    for (const si of [...byEl.keys()].sort((a, b) => a - b)) {
      if (below(si)) continue;
      const e = byEl.get(si);
      if (e.kinds.has('children')) {
        for (const a of attrsOf(si, e)) mark(si, 'attr', a);
        mark(si, 'slot');
        continue;
      }
      if (e.kinds.has('emptytext')) { out.ambiguous.push({ si, reason: 'empty element holds text' }); continue; }
      if (e.kinds.has('mixed')) { out.ambiguous.push({ si, reason: 'text beside elements' }); continue; }
      if (e.kinds.has('text')) mark(si, 'text');
      for (const a of attrsOf(si, e)) mark(si, 'attr', a);
    }
    return out;
  }

  // The edits that add the marks `list` ([{kind, name}]) to the element `fe` of the file `f`: written as the last attributes of the start
  // tag, an existing `data-ds-text` taking the new entries after one space (UI-WEB-202).
  function markEdits(f, fe, list) {
    const e = f.els[fe];
    const edits = [];
    const entries = list.filter((m) => m.kind !== 'slot').map((m) => m.name);
    const slot = list.find((m) => m.kind === 'slot');
    let tail = '';
    const ts = spanOf(e, 'data-ds-text');
    if (entries.length > 0) {
      if (ts === undefined) tail += ` data-ds-text="${entries.join(' ')}"`;
      else if (ts.valueEnd === ts.valueStart) edits.push({ start: ts.end, end: ts.end, insert: `="${entries.join(' ')}"` });
      else {
        const v = f.text.slice(ts.valueStart, ts.valueEnd);
        if (v[0] === '"' || v[0] === "'") {
          if (markup.htmlTrim(v.slice(1, -1)) === '') edits.push({ start: ts.valueStart + 1, end: ts.valueEnd - 1, insert: entries.join(' ') });
          else edits.push({ start: ts.valueEnd - 1, end: ts.valueEnd - 1, insert: ` ${entries.join(' ')}` });
        } else edits.push({ start: ts.valueStart, end: ts.valueEnd, insert: `"${v} ${entries.join(' ')}"` });
      }
    }
    if (slot !== undefined) tail += ` data-ds-slot="${slot.name}"`;
    if (tail !== '') {
      const point = e.spans.length > 0 ? e.spans[e.spans.length - 1].end : nameEnd(f.text, e);
      edits.push({ start: point, end: point, insert: tail });
    }
    return edits;
  }

  // ---------------------------------------------------------------------------
  // The run
  // ---------------------------------------------------------------------------

  const original = new Map();
  const readCache = new Map();
  // The file `rel` as it was read, before the run changed anything.
  const asRead = (rel) => {
    if (!readCache.has(rel)) readCache.set(rel, { text: original.get(rel), els: markup.elements(original.get(rel)) });
    return readCache.get(rel);
  };
  // The line printed for the offset `off` of the file `f` as the run holds it now.
  const lineOf = (f, off) => lineAsRead(asRead(f.rel), f, off);
  const touched = new Set();
  const unparsable = [];
  const procFiles = [];
  for (const rel of during(files, fileAt)) {
    const f = loadFile(rel);
    original.set(rel, f.error ? null : f.text);
    let bad = f.error === true;
    if (!bad) {
      try {
        const copies = scanCopies(f);
        // As for `refresh`: where there is a copy to cut out, an element no end tag closes makes the nesting uncertain.
        bad = copies.length > 0 && f.els.some((e) => !e.closed);
      } catch (e) {
        if (!(e instanceof markup.ParseError)) throw e;
        bad = true;
      }
    }
    if (bad) { flagged.add(rel); if (inScope(rel)) unparsable.push(`EMBED-UNPARSABLE ${rel}`); } else procFiles.push(rel);
  }

  const markLines = new Set();
  const markedIds = new Set();
  const copyLines = [];
  const pending = new Map(); // `${file}#${element index}` -> the finding line of a copy not converted yet
  const pendingKind = new Map();
  const pendingId = new Map(); // the same keys -> the element ID of the copy
  // The samples outside the scope that inference would have marked or found ambiguous, from the last inference pass (UI-WEB-326).
  let withheld = [];
  let inferAmbiguity = [];
  const ambiguousIds = new Set();
  let converted = 0;

  const sizedOut = (c) => c.el.end - c.el.start;

  // The sources of the usable states of a copy's element at the nesting depth of the copy.
  // UI-WEB-569: a state with `noVisual` renders nothing, so no copy is taken for it.
  const visualStates = (id) => palette.get(id).states.filter((st) => !st.noVisual);
  const statesOf = (id) => visualStates(id).map((st) => stateSource(id, st));
  const fits = (s, depth) => s.src.height + depth - 1 <= MAX_DEPTH;

  // Whether a copy that `convert` may still turn into an instance is one that the inference reads (the same filter as `byId` below).
  const isOpenCopy = (c) => !c.marksOnly && !c.tooDeep && palette.has(c.id);

  // `defer`: an element whose sample, or one of whose copies, still holds a copy nested in it waits for a later pass (UI-WEB-197, UI-WEB-395).
  // Read before that copy is converted, the nested copy differs from the instance the sample holds at that place, and the difference would infer
  // a slot mark for a text or content that passes through the nested instance once it is converted (UI-WEB-330). A nested copy that no state
  // matches stays a copy for good and would hold the element back for ever, so the last pass of a round runs with `defer` off.
  function inferPass(defer) {
    inferAmbiguity = [];
    withheld = [];
    ambiguousIds.clear();
    const byId = new Map();
    const openIn = new Map(); // file -> whether it holds an open copy
    for (const rel of during(procFiles, fileAt)) {
      const f = loadFile(rel);
      const open = scanCopies(f).filter(isOpenCopy);
      openIn.set(rel, open.length > 0);
      // The copies are in document order, so the next one lies inside this one exactly when it starts before this one ends: one pass per file.
      open.forEach((c, i) => {
        if (!byId.has(c.id)) byId.set(c.id, []);
        byId.get(c.id).push({ f, c, nested: i + 1 < open.length && open[i + 1].el.start < c.el.end });
      });
    }
    const perFile = new Map();
    for (const id of during([...palette.keys()].sort(cmp), () => null)) {
      const copies = byId.get(id);
      if (copies === undefined) continue;
      const states = statesOf(id).filter((s) => s.kind === 'ok');
      if (states.length === 0) continue;
      let held = false;
      if (defer) {
        for (const s of during(states, (x) => ({ rel: x.rel, id, state: x.state }))) {
          held = held || openIn.get(s.rel) === true || (!openIn.has(s.rel) && scanCopies(loadFile(s.rel)).some(isOpenCopy));
        }
      }
      if (defer && (held || copies.some((x) => x.nested))) continue;
      const feed = new Map(states.map((s) => [s.state, []]));
      // The node of a sample in another state of the element, by path (UI-WEB-468): the pairing of the two samples, cached for the pass.
      const pairs = new Map();
      const pairOf = (a, b) => {
        const key = `${a.state}\0${b.state}`;
        if (!pairs.has(key)) pairs.set(key, composer.pairedElements(a.src, b.src));
        return pairs.get(key);
      };
      for (const { f, c } of during(copies, (x) => ({ rel: x.f.rel, id, state: null }))) {
        if (sizedOut(c) > MAX_SIZE) continue;
        const ownedP = ownedOf(parentOf(f, c.el));
        const ownedX = ownedOfElement(id);
        const aligned = [];
        for (const s of states) {
          if (!fits(s, c.depth)) continue;
          const g = { S: s.side, C: f, marks: s.src.marks, ownedP, ownedX, rec: { P: [], overrides: [], fills: [], owned: [], order: [], held: [], pairs: new Map() }, places: [], selfSlot: c.fillAttr };
          g.heldBy = (si, a) => states.some((o) => {
            if (o === s) return false;
            const idx = pairOf(s, o).get(si);
            return idx !== undefined && spanOf(o.src.els[idx], a) !== undefined;
          });
          if (walkEl(g, 0, c.el.index, 'infer', false) === null) aligned.push({ s, places: g.places });
        }
        // A copy aligned with two states or more feeds neither (UI-WEB-198); whether a set could match the copy is no part of it (UI-WEB-239).
        if (aligned.length === 1) feed.get(aligned[0].s.state).push(...aligned[0].places);
      }
      // An optional entry inferred for a node goes into every state sample that holds the node and lacks the attribute (UI-WEB-468), so that a
      // copy that only a combination of states matches can carry it: the places are fed to those samples as well.
      const fed = new Map(states.map((s) => [s.state, feed.get(s.state).slice()]));
      for (const s of during(states, (x) => ({ rel: x.rel, id, state: x.state }))) {
        for (const pl of fed.get(s.state)) {
          if (pl.kind !== 'attr' || spanOf(s.src.els[pl.si], pl.attr) !== undefined) continue;
          for (const o of states) {
            if (o === s) continue;
            const idx = pairOf(s, o).get(pl.si);
            if (idx === undefined || spanOf(o.src.els[idx], pl.attr) !== undefined) continue;
            if ((o.src.marks.entriesOf.get(idx) || []).some((x) => x.endsWith(`@${pl.attr}`))) continue;
            feed.get(o.state).push({ kind: 'attr', si: idx, attr: pl.attr });
          }
        }
      }
      const writes = [];
      const ambiguous = [];
      const outside = [];
      let anyAmbiguous = false;
      const nameOf = namerOf(id, pairOf);
      for (const s of during(states, (x) => ({ rel: x.rel, id, state: x.state }))) {
        const places = feed.get(s.state);
        if (places.length === 0) continue;
        const f = loadFile(s.rel);
        const map = mapSample(f, id, s.src.els);
        if (map === null) continue;
        const r = resolvePlaces(s.src, places, (si, kind, attr) => (banned.marks.has(`${s.rel}#${map.get(si)}#${kind}#${attr}`) ? null : nameOf(s.state, si, kind, attr, inScope(s.rel))));
        if (r.ambiguous.length > 0) anyAmbiguous = true;
        // A sample outside the scope gets no mark and its ambiguity is no finding and no block (UI-WEB-325); it is noted for UI-WEB-326 below.
        if (!inScope(s.rel)) { outside.push({ rel: s.rel, id, state: s.state, ambiguous: r.ambiguous.length > 0, marks: r.marks.length > 0 }); continue; }
        for (const a of r.ambiguous) ambiguous.push(`CONVERT-AMBIGUOUS ${s.rel}:${lineOf(f, f.els[map.get(a.si)].start)} ${id} ${s.state} ${a.reason}`);
        writes.push({ s, f, map, marks: r.marks });
      }
      // What a run with no path would have done to the samples left out: add a mark (not where a state of the element is ambiguous) or find an ambiguity.
      for (const o of outside) if (o.ambiguous || (o.marks && !anyAmbiguous)) withheld.push(o);
      if (ambiguous.length > 0) {
        // Nothing is written for an element whose marks are ambiguous (UI-WEB-201).
        ambiguousIds.add(id);
        inferAmbiguity.push(...ambiguous);
        continue;
      }
      for (const w of during(writes, (x) => ({ rel: x.s.rel, id, state: x.s.state }))) {
        if (w.marks.length === 0) continue;
        const bySi = new Map();
        for (const m of w.marks) {
          if (!bySi.has(m.si)) bySi.set(m.si, []);
          bySi.get(m.si).push(m);
          const fe = w.map.get(m.si);
          const line = `${w.s.rel}:${lineOf(w.f, w.f.els[fe].start)} ${id} ${w.s.state} ${m.kind === 'slot' ? 'slot' : 'text'} ${m.name}`;
          markLines.add(`CONVERT-MARK ${line}`);
          const order = palette.get(id).states.findIndex((st) => st.name === w.s.state);
          journal.marks.push({ state: w.s.state, key: `${w.s.rel}#${fe}#${m.kind}#${m.attr || ''}`, optional: m.kind === 'attr' && spanOf(w.s.src.els[m.si], m.attr) === undefined, id, order, rel: w.s.rel, fe, kind: m.kind, name: m.name, line });
        }
        if (!perFile.has(w.s.rel)) perFile.set(w.s.rel, []);
        for (const [si, list] of bySi) perFile.get(w.s.rel).push(...markEdits(w.f, w.map.get(si), list));
        markedIds.add(id);
      }
    }
    for (const [rel, edits] of during(perFile, ([x]) => whereOf(x))) {
      setText(rel, markup.applyEdits(loadFile(rel).text, edits));
      touched.add(rel);
    }
    if (perFile.size > 0) { resetSources(); sourceCache.clear(); compCache.clear(); }
    return perFile.size > 0;
  }

  // The edits that turn the copy `c` into the instance of `state` (UI-WEB-204): the records of UI-WEB-176 in the form and the order of
  // UI-WEB-178, written where the expansion has them so that the first `refresh` changes whitespace only (UI-WEB-211).
  function copyEdits(g, rec, c, state, accept = false) {
    const { S, C } = g;
    const byEl = new Map();
    const at = (si) => { if (!byEl.has(si)) byEl.set(si, { mine: new Set(), slot: null, attr: null }); return byEl.get(si); };
    for (const o of rec.overrides) at(o.si).mine.add(o.entry);
    for (const f of rec.fills) at(f.si).slot = f.name;
    for (const w of rec.owned) { const x = at(w.si); x.attr = w.names; x.hasRecord = w.hasRecord === true; }
    // The carried owned names that the sample lacks on its element stand after the record of the expansion (UI-WEB-252).
    const addsOf = (si, info) => (info.attr === null ? 0 : info.attr.filter((n) => spanOf(S.els[si], n) === undefined).length);
    const edits = [];
    const groups = new Map();
    for (const [si, info] of byEl) {
      // A passed-through node keeps the record the nested instance holds there: nothing is written (UI-WEB-331), but for the record of the
      // owned attributes that its nested instance does not hold yet (UI-WEB-455).
      const through = g.marks.through.has(si);
      if (si === 0 || (through && !(g.marks.nestedOwned.has(si) && info.attr !== null && !info.hasRecord))) continue;
      const se = S.els[si];
      const ce = C.els[rec.pairs.get(si)];
      const ts = spanOf(se, 'data-ds-text');
      const ss = spanOf(se, 'data-ds-slot');
      const as = spanOf(se, 'data-ds-attr');
      const kept = [];
      // A record the copy holds as the expansion writes it stays where it is (UI-WEB-459): it is no record to write, and no extra attribute of the
      // copy: it counts among the spans of the sample that the insert point is found by, so a record that is written stands in the order of the sample.
      const held = new Set(rec.held.filter((x) => x.si === si).map((x) => x.name));
      const entries = (g.marks.entriesOf.get(si) || []).filter((x) => info.mine.has(x));
      if (!through && ts !== undefined && entries.length > 0 && !held.has('data-ds-text')) kept.push({ span: ts, text: `data-ds-text="${entries.join(' ')}"` });
      if (!through && ss !== undefined && info.slot !== null && !held.has('data-ds-slot')) kept.push({ span: ss, text: S.text.slice(ss.start, ss.end) });
      if (as !== undefined && info.attr !== null && !held.has('data-ds-attr')) kept.push({ span: as, text: `data-ds-attr="${info.attr.join(' ')}"` });
      // The records stand in the order of the sample's marks, as the expansion keeps them (UI-WEB-252).
      kept.sort((a, b) => a.span.start - b.span.start);
      // The attributes of the copy that the sample's spans correspond to: not a mark, and not a declared name the copy lacks.
      const lacking = new Set((g.marks.owned.get(si) || []).filter((n) => info.attr === null || !info.attr.includes(n)));
      // A passed-through node of the copy holds the records of its nested instance as the sample has them, so they count there.
      const plain = se.spans.filter((s) => s.name !== markup.INLINE).filter((s) => held.has(s.name) || (through || (s.name !== 'data-ds-text' && s.name !== 'data-ds-slot')) && s.name !== 'data-ds-attr' && !lacking.has(s.name));
      const adds = addsOf(si, info);
      for (const k of kept) {
        // The whitespace before the mark as the sample has it, after the attribute the sample has before it.
        let lo = nameEnd(S.text, se);
        for (const s of se.spans) if (s.end <= k.span.start && s.end > lo) lo = s.end;
        let from = k.span.start;
        while (from > lo && isWsChar(S.text[from - 1])) from--;
        // A record after the mark of the owned attributes stands after the names that follow that mark.
        const j = plain.filter((s) => s.end <= k.span.start).length - 1 + (as !== undefined && info.attr !== null && k.span.start > as.start ? adds : 0);
        const pos = j < 0 ? nameEnd(C.text, ce) : ce.spans[j].end;
        groups.set(pos, (groups.get(pos) || '') + S.text.slice(from, k.span.start) + k.text);
      }
    }
    for (const [pos, insert] of groups) edits.push({ start: pos, end: pos, insert });
    // UI-WEB-489: the fill of a node slot is recorded on the element of the copy at the place: at the place of UI-WEB-178 among the records of an instance,
    // after the last attribute of the start tag of any other element (UI-WEB-202). An element that holds the record already is left as it is.
    // UI-WEB-531: the record written is `data-ds-fill`, whether or not the element marks a slot on its root. An element that holds it already is left as it is, and
    // so is one that holds the v2.60.0 form of the same slot where that form is read (UI-WEB-527, UI-WEB-532): no run turns one form into the other.
    for (const nf of rec.nodeFills || []) {
      const ne = C.els[nf.ci];
      if (spanOf(ne, 'data-ds-fill') !== undefined) continue;
      if (ne.attrs.has('data-ds-slot') && markup.htmlTrim(ne.attrs.get('data-ds-slot')) === nf.name && !marksSlotName(C, nf.ci, nf.name)) continue;
      let after = ne.spans.length > 0 ? ne.spans[ne.spans.length - 1].end : nameEnd(C.text, ne);
      if (ne.attrs.has('data-ds-state')) {
        // UI-WEB-529, UI-WEB-178: after `data-ds-slot` and before `data-ds-closed-slot`.
        after = nameEnd(C.text, ne);
        for (const s of ne.spans) if (['data-ds-state', 'data-ds-class', 'data-ds-text', 'data-ds-slot'].includes(s.name) && s.end > after) after = s.end;
      }
      edits.push({ start: after, end: after, insert: ` data-ds-fill="${nf.name}"` });
    }
    // The root classes of a copy of several states, in the order of the composition (UI-WEB-233): the one write that is no insertion.
    if (rec.classEdit !== undefined) edits.push(rec.classEdit);
    // The attributes of the start tags that are in another order than the expansion's (UI-WEB-481); a start tag that the closed-node write below
    // replaces whole is in the order of the expansion already.
    const wholeTag = new Set((rec.closedFix || []).map((x) => x.ci));
    for (const o of rec.order) if (!wholeTag.has(o.ci)) edits.push(...o.edits);
    // The closed node and the marks inside its fill that lack a record the expansion writes take the tag of the expansion (UI-WEB-442, UI-WEB-443).
    for (const ci of new Set((rec.closedFix || []).map((x) => x.ci))) edits.push({ start: C.els[ci].start, end: C.els[ci].tagEnd, insert: rec.closedFix.find((x) => x.ci === ci).text });
    // The root: the records come last in a fixed order.
    const ce0 = C.els[c.el.index];
    const root = byEl.get(0) || { mine: new Set(), slot: null, attr: null };
    let tail = ` data-ds-state="${state}"`;
    if (rec.P.length > 0) tail += ` data-ds-class="${rec.P.join(' ')}"`;
    const rootEntries = (g.marks.entriesOf.get(0) || []).filter((x) => root.mine.has(x));
    if (rootEntries.length > 0) tail += ` data-ds-text="${rootEntries.join(' ')}"`;
    if (root.slot !== null) tail += ` data-ds-slot="${root.slot}"`;
    if (c.nodeFill && !accept && spanOf(ce0, c.fillAttr) !== undefined) tail += ` ${c.fillAttr}="${c.nodeFill}"`;
    if (root.attr !== null) tail += ` data-ds-attr="${root.attr.join(' ')}"`;
    // The carried names that the sample's root lacks are the last attributes of the copy, after the records (UI-WEB-257).
    // The optional attributes the copy carries (UI-WEB-464) are its very last attributes, after the carried names too (UI-WEB-465).
    const optionalAtRoot = rec.overrides.filter((o) => o.si === 0 && o.entry.includes('@') && spanOf(S.els[0], o.entry.slice(o.entry.indexOf('@') + 1)) === undefined).length;
    // A copy that fills a node slot of the instance around it carries the record of that slot: the instance it becomes writes it at the place of UI-WEB-178,
    // after the text entries and before the owned attributes. The acceptance of the instance judges it as if the record were not there (UI-WEB-486).
    const slotSpan = c.nodeFill ? spanOf(ce0, c.fillAttr) : undefined;
    const spans = slotSpan === undefined ? ce0.spans : ce0.spans.filter((s) => s !== slotSpan);
    if (slotSpan !== undefined) edits.push(removal(C.text, ce0, slotSpan));
    const rootAt = spans.length - optionalAtRoot - addsOf(0, root) - 1;
    const point = rootAt >= 0 ? spans[rootAt].end : nameEnd(C.text, ce0);
    edits.push({ start: point, end: point, insert: tail });
    return edits;
  }

  // ---------------------------------------------------------------------------
  // Sets of several states (UI-WEB-230 to UI-WEB-239)
  // ---------------------------------------------------------------------------

  // The compositions, per element, set and overrides: the same for every copy, so built once (UI-WEB-232). Cleared with the sources.
  const compCache = new Map();
  const NO_COVER = { entries: [], slots: [] };
  const coverKey = (cv) => `${cv.entries.join(' ')}|${cv.slots.join(' ')}`;
  // {kind: 'ok', side, marks, classes} | {kind: 'conflict', conflicts} | {kind: 'large'} | {kind: 'bad'} (a composition `refresh` cannot expand).
  // `local` is the cache of one subset of the search (UI-WEB-232), a Map or null: a subset's compositions (up to three, up to 4083
  // subsets for 12 candidates) are kept there and dropped with it, and only those of a subset that matched are moved to `compCache`
  // (the copies of one instance are the ones that reuse them). The set of all candidates goes to `compCache` at once: every copy of the
  // element is compared with it, for the nearest state and the conflict.
  function composition(id, baseS, set, cover, local = null) {
    const key = `${id}\0${set.map((s) => s.state).join(',')}\0${coverKey(cover)}`;
    if (compCache.has(key)) return compCache.get(key);
    if (local !== null && local.has(key)) return local.get(key);
    const r = composer.compose(baseS.src, set.map((s) => ({ name: s.state, src: s.src })), cover);
    let out;
    if (r.large || (r.text !== undefined && r.text.length > MAX_SIZE)) out = { kind: 'large' };
    else if (r.unusable !== undefined) out = { kind: 'bad' };
    else if (r.conflicts !== undefined) out = { kind: 'conflict', conflicts: r.conflicts };
    else {
      let els;
      try { els = markup.elements(r.text); } catch (e) { if (!(e instanceof markup.ParseError)) throw e; els = []; }
      // The composed text breaks a rule of the marks (UI-WEB-241): there is nothing to expand.
      const marks = els.length === 0 ? { error: 'unparsable' } : readMarks(r.text, els, id);
      out = marks.error !== undefined || !els[0].closed ? { kind: 'bad' } : { kind: 'ok', side: { text: r.text, els }, marks, classes: tokens(els[0].attrs.get('class')) };
    }
    (local === null ? compCache : local).set(key, out);
    return out;
  }
  // The overrides that clear every conflict at a place that a mark of the composed result of the set names (UI-WEB-245): what the copy
  // may override. A mark that only the sample of the base or of a state carries, and the composition does not keep, clears nothing.
  const coverAll = (baseS, set) => composer.composedCover(baseS.src, set.map((s) => s.src));
  const coverOf = (rec) => ({ entries: [...new Set(rec.overrides.map((o) => o.entry))].sort(), slots: [...new Set(rec.fills.map((x) => x.name))].sort() });

  // The candidates of the copy `c`, from which the sets of several states are drawn (UI-WEB-231, UI-WEB-232): {base, cand, large}, null
  // where the element has no sets (no base state, an unusable base, fewer than two states with an own change). `usable` holds the states
  // that fit.
  function setsOf(f, c, usable) {
    const element = palette.get(c.id);
    if (element.base === null || element.base === undefined) return null;
    const baseS = usable.find((s) => s.state === element.base);
    if (baseS === undefined) return null;
    const others = usable.filter((s) => s.state !== element.base);
    if (others.length < 2) return null;
    // A state with no own change is never a candidate (UI-WEB-234): counted on the samples alone, before the copy is read, so an
    // element with fewer than two states of change costs nothing here.
    if (others.filter((s) => { const r = composer.ownChange(baseS.src, s.src); return r.changed === true || r.large === true; }).length < 2) return null;
    const copy = composer.readCopy(baseS.src, f.text.slice(c.el.start, c.el.end));
    if (copy === null) return null;
    if (copy.large) return { base: baseS, cand: [], large: true };
    const cand = [];
    let large = false;
    // The first state, in the order of the palette, that the copy shows in part only, and the first place of its changes that does not
    // hold (UI-WEB-461): the reason of a copy no set matches.
    let dropped = null;
    for (const s of others) {
      const r = composer.showsChanges(baseS.src, s.src, copy);
      if (r.large) large = true;
      else if (r.shows) cand.push(s);
      else if (r.dropped !== null && dropped === null) dropped = `state ${s.state} dropped at ${r.dropped}`;
    }
    return { base: baseS, cand, large, dropped, copy, needs: composer.needsOf(baseS.src, cand.map((s) => s.src), copy) };
  }

  // Whether the subset `set` of the candidates can equal the copy, judged without a composition (UI-WEB-232). Two necessary conditions,
  // so a false answer is never given for a subset that matches:
  // 1. The root classes. The walk of a set takes the copy's tokens that the composition or the element owns, and they must be exactly
  //    the classes of the composition (the base's classes that no state of the subset removes, then those it adds): the very test
  //    `rootParents` makes, here on `composedClasses`, which needs no text. A copy with no class, or a composition with none, is not judged.
  // 2. The changes. Every change of the copy at a place no mark lets differ is made by some state of the subset (`needsOf`, `coversNeeds`).
  function mayMatch(f, c, info, set, ownedX) {
    const srcs = set.map((s) => s.src);
    const ce = f.els[c.el.index];
    if (ce.attrs.has('class')) {
      const k = composer.composedClasses(info.base.src, srcs);
      if (k.classes !== undefined && k.classes.length > 0) {
        const comp = new Set(k.classes);
        const own = tokens(ce.attrs.get('class')).filter((x) => comp.has(x) || ownedX.has(x));
        if (own.length !== comp.size || new Set(own).size !== own.length || own.some((x) => !comp.has(x))) return false;
      }
    }
    return composer.coversNeeds(info.base.src, srcs, info.needs);
  }

  // The subsets of `cand` of exactly `size` states, each in the order of the palette (UI-WEB-232, UI-WEB-235).
  function subsetsOf(cand, size) {
    const out = [];
    const pick = (from, chosen) => {
      if (chosen.length === size) { out.push(chosen.slice()); return; }
      // Stop once too few states remain to reach the size.
      for (let i = from; i <= cand.length - (size - chosen.length); i++) {
        chosen.push(cand[i]);
        pick(i + 1, chosen);
        chosen.pop();
      }
    };
    pick(0, []);
    return out;
  }
  // A copy with more candidates than this is searched for no subset (UI-WEB-232).
  const MAX_CANDIDATES = 12;

  // The comparison of the copy with the composition of `set`: {kind: 'hit', g} | {kind: 'miss', d} | {kind: 'conflict', conflicts} |
  // {kind: 'large'} | {kind: 'bad'} | {kind: 'none'} (a composition that is conflict-free only while a mark clears its conflict, and the
  // copy has no override or fill there).
  function matchSet(f, c, info, set, ownedP, ownedX, local = null) {
    let comp = composition(c.id, info.base, set, NO_COVER, local);
    const provisional = comp.kind === 'conflict';
    if (provisional) comp = composition(c.id, info.base, set, coverAll(info.base, set), local);
    if (comp.kind !== 'ok') return comp;
    const run = (cm) => {
      const g = { S: cm.side, C: f, marks: cm.marks, ownedP, ownedX, rec: { P: [], overrides: [], fills: [], owned: [], order: [], held: [], pairs: new Map() }, places: null, setClasses: cm.classes, selfSlot: c.fillAttr };
      return { g, d: walkEl(g, 0, c.el.index, 'match', false) };
    };
    let r = run(comp);
    if (r.d !== null) return { kind: 'miss', d: r.d };
    if (provisional) {
      // The instance as it would be written overrides and fills exactly what the copy does: its composition has to stand without a
      // conflict, or `refresh` would leave it untouched (UI-WEB-222, UI-WEB-237).
      const cover = coverOf(r.g.rec);
      const again = composition(c.id, info.base, set, cover, local);
      if (again.kind !== 'ok') return { kind: 'none' };
      if (again.side.text !== comp.side.text) {
        const r2 = run(again);
        if (r2.d !== null || coverKey(coverOf(r2.g.rec)) !== coverKey(cover)) return { kind: 'none' };
        r = r2;
      }
    }
    return { kind: 'hit', g: r.g };
  }

  // The sets of the copy and what the comparison gives: {hits: [{names, g}], misses: [{key, d}], conflict: text | null, large}. The
  // subsets of the candidates go by increasing size and stop after the first size with a hit (UI-WEB-232); the set of all candidates is
  // the last, and the only one a conflict is reported for. More than 12 candidates are no search: that set alone is compared, for the
  // nearest state (UI-WEB-239), and `large` is set.
  function compareSets(f, c, usable, ownedP, ownedX) {
    const out = { hits: [], misses: [], conflict: null, dropped: null, large: false };
    const info = setsOf(f, c, usable);
    if (info === null) return out;
    out.large = info.large;
    out.dropped = info.dropped;
    const n = info.cand.length;
    if (n < 2) return out;
    const tooMany = n > MAX_CANDIDATES;
    if (tooMany) out.large = true;
    const compare = (set) => {
      const all = set.length === n;
      // The subsets that cannot equal the copy are not composed; the set of all candidates always is.
      if (!all && !mayMatch(f, c, info, set, ownedX)) return;
      const local = all ? null : new Map();
      const r = matchSet(f, c, info, set, ownedP, ownedX, local);
      if (r.kind === 'hit') {
        if (!tooMany) {
          out.hits.push({ names: set.map((s) => s.state), g: r.g });
          if (local !== null) for (const [k, v] of local) compCache.set(k, v);
        }
      // Only the set of all candidates is a nearest state of a no-match finding (UI-WEB-239).
      } else if (r.kind === 'miss') { if (all) out.misses.push({ key: set.map((s) => s.state).join(','), d: r.d }); }
      else if (r.kind === 'large') out.large = true;
      else if (r.kind === 'conflict' && all) {
        // The set of all candidates is the one a conflict is reported for, when the copy has the root classes of its composition (UI-WEB-236).
        const k = composer.composedClasses(info.base.src, set.map((s) => s.src));
        const comp = new Set(k.classes || []);
        const ce = f.els[c.el.index];
        const own = ce.attrs.has('class') ? tokens(ce.attrs.get('class')).filter((x) => comp.has(x) || ownedX.has(x)) : [];
        if (k.classes !== undefined && own.length === comp.size && new Set(own).size === own.length && own.every((x) => comp.has(x))) {
          const first = r.conflicts.slice().sort((a, b) => cmp(a.place, b.place))[0];
          out.conflict = `states conflict at ${first.place}: ${first.s1},${first.s2}`;
        }
      }
    };
    if (tooMany) { compare(info.cand); return out; }
    for (let size = 2; size <= n && out.hits.length === 0; size++) for (const set of subsetsOf(info.cand, size)) compare(set);
    return out;
  }

  // The parent and the nesting level `check` gives an instance at this place of the file as it is now: the nearest enclosing instance (an
  // unmarked copy is neither a parent nor a level for `check`, UI-WEB-152, UI-WEB-190) or, with none, the entities the file shows. This
  // is not the parent of the comparison of a copy (`parentOf`, UI-WEB-195); a copy that still encloses the element is judged again once it
  // is an instance, in a later round.
  function checkContext(f, el) {
    const own = ownSet(f);
    let depth = 1;
    let parent = null;
    for (let a = el.parent; a >= 0; a = f.els[a].parent) {
      const e = f.els[a];
      if (!hasDs(e) || own.has(a) || !e.attrs.has('data-ds-state') || (e.attrs.has('data-ds-change') && hasChange(e.attrs.get('data-ds-change')))) continue;
      if (parent === null) parent = parentById(tagIdOf(e.attrs.get('data-ds')));
      depth++;
    }
    return { parent: parent === null ? fileParent(f.rel) : parent, depth };
  }

  // The acceptance of the instance a copy would become (UI-WEB-365, UI-WEB-368): the instance, with the edits `convert` would write, is judged
  // by the code of `check` itself (`checkInstance`), the whitespace of UI-WEB-210 and UI-WEB-216 not a drift (it is compared as the comparison
  // of a copy compares it). Returns the reason `check: <code> line <n> <ID>` of the first finding in byte order, or null when it is accepted.
  // Only the copy is parsed (the edits lie in it), its line shifted back to its place in the file; an edit outside it falls back to the file.
  // The state samples that an instance reads: an unmarked copy left in the fill of an instance written there makes every reader EMBED-SOURCE-UNPARSABLE
  // (EMBED-NO-STATE), which `check` of the instance alone does not say. Whether a sample is read is found only when a copy is about to be accepted in
  // one, by a scan of the other files for a tag of the element that names the state; kept per sample.
  const ownersOf = new Map();
  for (const [id, el] of palette) {
    for (const st of el.states) {
      if (typeof st.sample !== 'string') continue;
      if (!ownersOf.has(st.sample)) ownersOf.set(st.sample, []);
      ownersOf.get(st.sample).push({ id, state: st.name });
    }
  }
  // The index of the readers: element ID -> files that hold a tag of it, with the states it names (null for a copy, which may become an instance of any
  // state: it counts as a reader, so the answer does not depend on which file is converted first). Built on the first question from the parsed
  // files (a `>` in an attribute value is no trouble) and dropped whenever a text changes, so a round never answers from texts it has replaced.
  const readersOf = () => {
    if (readerIndex === null) {
      readerIndex = new Map();
      for (const rel of during(files, fileAt)) {
        for (const e of loadFile(rel).els) {
          if (!hasDs(e)) continue;
          const id = tagIdOf(e.attrs.get('data-ds'));
          if (!readerIndex.has(id)) readerIndex.set(id, []);
          readerIndex.get(id).push({ rel, states: e.attrs.has('data-ds-state') ? tokens(e.attrs.get('data-ds-state')) : null });
        }
      }
    }
    return readerIndex;
  };
  const isReadSample = (rel) => {
    if (!ownersOf.has(rel)) return false;
    const index = readersOf();
    return ownersOf.get(rel).some(({ id, state }) => (index.get(id) || []).some((r) => r.rel !== rel && (r.states === null || r.states.includes(state))));
  };
  // The findings of `check` for the element `node` of the file `f` with `edits` applied (the ones inside it, or the whole file).
  function findingsAt(f, node, edits) {
    const { start, end } = node;
    const inside = edits.every((e) => e.start >= start && e.end <= end);
    const lo = inside ? start : 0;
    const text = markup.applyEdits(f.text.slice(lo, inside ? end : f.text.length), edits.map((e) => ({ start: e.start - lo, end: e.end - lo, insert: e.insert })));
    const file = parseFile(f.rel, text);
    const el = file.els[inside ? 0 : node.index];
    const tolerate = (own, e) => sameButWhitespace(file, own, e);
    const where = checkContext(f, node);
    const base = inside ? lineAt(f, start) - 1 : 0;
    const found = checkInstance(file, el, where.parent, where.depth, fileParent(f.rel).ids, base, tolerate, () => isReadSample(f.rel));
    return { found, readLine: (n, id) => findingLine(asRead(f.rel), file, n, id, inside ? node.index : 0, base) };
  }
  function checkReason(f, c, edits) {
    const { found, readLine } = findingsAt(f, c.el, edits);
    if (found.length === 0) return null;
    const first = found.slice().sort(cmp)[0];
    const code = first.slice(0, first.indexOf(' '));
    const m = /^(\d+) (\S+)/.exec(first.slice(code.length + 1 + f.rel.length + 1));
    return `check: ${code} line ${readLine(Number(m[1]), m[2])} ${m[2]}`;
  }

  // Judges one copy: {status: 'convert', edits, state, shown} | {status: 'unmatched', reason} | {status: 'ambiguous', detail}.
  function judge(f, c, useSets) {
    const unmatched = (reason) => ({ status: 'unmatched', reason });
    const element = palette.get(c.id);
    if (element === undefined) return unmatched('unknown element');
    if (c.marksOnly) return unmatched('marks without a state');
    if (c.tooDeep) return unmatched('too deep');
    const infos = statesOf(c.id);
    const oks = infos.filter((s) => s.kind === 'ok');
    if (oks.length === 0) {
      if (infos.some((s) => s.kind === 'cycle')) return unmatched('cycle');
      if (infos.some((s) => s.kind === 'large')) return unmatched('too large');
      return unmatched(`sample unusable: ${infos.find((s) => s.kind === 'unusable').reason}`);
    }
    if (sizedOut(c) > MAX_SIZE) return unmatched('too large');
    const usable = oks.filter((s) => fits(s, c.depth));
    if (usable.length === 0) return unmatched('too deep');
    const ownedP = ownedOf(parentOf(f, c.el));
    const ownedX = ownedOfElement(c.id);
    // The single states first, exactly as without combinations (UI-WEB-196): one match converts, several are the single-state
    // ambiguity, and either stands whatever sets of several states the copy also equals. Only a copy no single state matches is
    // compared with the sets (UI-WEB-232), and only in a pass run with `useSets`: the early one of a round, once no single state converts and
    // the marks that are not held back are inferred (a copy of an element held back by a nested copy is then compared before its own marks are
    // inferred, so the nested copy converts before they are), and the last one, after the final inference.
    const hits = [];
    const misses = [];
    const show = (h) => h.names.join(',');
    for (const s of usable) {
      const g = { S: s.side, C: f, marks: s.src.marks, ownedP, ownedX, rec: { P: [], overrides: [], fills: [], owned: [], order: [], held: [], pairs: new Map() }, places: null, selfSlot: c.fillAttr };
      const d = walkEl(g, 0, c.el.index, 'match', false);
      if (d === null) hits.push({ names: [s.state], g }); else misses.push({ key: s.state, d });
    }
    let sets = { hits: [], misses: [], conflict: null, dropped: null, large: false };
    if (hits.length === 0 && useSets) {
      sets = compareSets(f, c, usable, ownedP, ownedX);
      hits.push(...sets.hits);
      misses.push(...sets.misses);
    }
    if (hits.length === 1) {
      const { names, g } = hits[0];
      const edits = copyEdits(g, g.rec, c, names.join(' '));
      const size = sizedOut(c) + edits.reduce((n, e) => n + e.insert.length - (e.end - e.start), 0);
      if (size > MAX_SIZE) return unmatched('too large');
      // A copy that a state or a set matches is still a copy when `check` would reject its instance (UI-WEB-365): the last reason (UI-WEB-367).
      // The acceptance of a copy that fills a node slot judges the instance as if the record of the slot were not on it (UI-WEB-486): the record is the
      // business of the instance around it, which is not in the text that is judged.
      const rejected = checkReason(f, c, c.nodeFill ? copyEdits(g, g.rec, c, names.join(' '), true) : edits);
      if (rejected !== null) return unmatched(rejected);
      const uses = [...g.rec.overrides.map((x) => ({ kind: 'text', name: x.entry })), ...g.rec.fills.map((x) => ({ kind: 'slot', name: x.name }))];
      return { status: 'convert', edits, state: names.join(' '), shown: names.join(','), uses: uses.map((u) => ({ ...u, id: c.id, states: names })) };
    }
    if (hits.length > 1) {
      const shown = hits.map(show).sort(cmp);
      // Single states: the line of UI-WEB-206; sets of several states: the line that names the sets (UI-WEB-235).
      return { status: 'ambiguous', detail: hits.every((h) => h.names.length === 1) ? `states ${shown.join(',')}` : `combinations ${shown.join(' ')}` };
    }
    if (ambiguousIds.has(c.id)) return unmatched(`marks of ${c.id} ambiguous`);
    if (sets.large) return unmatched('too large');
    // A dropped state ranks before the conflict of the set of all candidates (UI-WEB-462).
    if (sets.dropped === null && sets.conflict !== null) return unmatched(sets.conflict);
    // The nearest state: the first difference that comes last in the copy, ties to the first state by byte order (UI-WEB-196). A set of
    // several states is a state here, its name the names joined by a comma (UI-WEB-239).
    misses.sort((a, b) => b.d.off - a.d.off || cmp(a.key, b.key));
    const near = misses[0];
    // The states whose sample is unusable were left out of the comparison; the reason names them, in palette order, so that the reader does not
    // chase the difference of the nearest usable state when a skipped one is the likely match (UI-WEB-205).
    const skipped = visualStates(c.id).filter((_, i) => infos[i].kind === 'unusable').map((st) => st.name);
    const list = skipped.length === 0 ? '' : ` (unusable: ${skipped.join(',')})`;
    // UI-WEB-597: a state shown in part only is a second note, after the difference to the nearest state.
    const note = sets.dropped === null ? '' : `; ${sets.dropped}`;
    return unmatched(`no state matches${list}; ${near.key} first differs at line ${lineOf(f, near.d.off)}: ${near.d.place}${note}`);
  }

  // The start tags that the edits of one copy change, as they were and as they are: what withholding the copy puts back.
  function tagEdits(f, edits) {
    const per = new Map();
    for (const e of edits) {
      let lo = 0;
      let hi = f.els.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (f.els[mid].start <= e.start) lo = mid; else hi = mid - 1;
      }
      if (!per.has(lo)) per.set(lo, []);
      per.get(lo).push(e);
    }
    return [...per].map(([idx, list]) => {
      const el = f.els[idx];
      const before = f.text.slice(el.start, el.tagEnd);
      return { idx, before, after: markup.applyEdits(before, list.map((e) => ({ start: e.start - el.start, end: e.end - el.start, insert: e.insert }))) };
    });
  }

  function convertPass(useSets) {
    let changed = false;
    for (const rel of during(procFiles, fileAt)) {
      let f = loadFile(rel);
      const top = scanCopies(f).reduce((m, c) => Math.max(m, c.depth), 0);
      // The deepest copies first, so a copy is compared with the copies nested in it as the instances they became (UI-WEB-197).
      for (let d = top; d >= 1; d--) {
        f = loadFile(rel);
        const edits = [];
        for (const c of during(scanCopies(f).filter((x) => x.depth === d), (x) => ({ rel, id: x.id, state: null }))) {
          // The element index is stable (only attributes are inserted), the line alone is not unique when copies share it.
          const key = `${rel}#${c.el.index}`;
          const at = `${rel}:${lineOf(f, c.el.start)} ${c.id}`;
          let r = judge(f, c, useSets);
          // UI-WEB-586, UI-WEB-587: a withheld copy, and one that needed a withheld mark, stays a copy with the reason of the finding.
          const held = `${rel}#${c.el.index}`;
          const why = banned.copies.has(held) ? banned.copies.get(held) : (r.status === 'unmatched' ? needed.get(held) : undefined);
          if (why !== undefined && r.status !== 'ambiguous') r = { status: 'unmatched', reason: why };
          if (r.status === 'convert') {
            if (inScope(rel)) journal.copies.push({ key: held, rel, id: c.id, tags: tagEdits(f, r.edits) });
            // `idx` to `last` are the elements of the copy: it converts only with the marks used in that range.
            let last = c.el.index;
            while (last + 1 < f.els.length && f.els[last + 1].start < c.el.end) last++;
            journal.uses.push({ key: held, rel, idx: c.el.index, last, needs: r.uses });
            edits.push(...r.edits);
            pending.delete(key);
            if (inScope(rel)) {
              copyLines.push(`CONVERT-COPY ${rel}:${lineOf(f, c.el.start)} ${c.id} ${r.shown}`);
              converted++;
            }
          } else if (!inScope(rel)) {
            // A copy outside the scope is judged and never named.
            pending.delete(key);
          } else if (r.status === 'ambiguous') {
            pending.set(key, `CONVERT-AMBIGUOUS ${at} ${r.detail}`);
            pendingKind.set(key, 'A');
            pendingId.set(key, c.id);
          } else {
            pending.set(key, `CONVERT-UNMATCHED ${at} ${r.reason}`);
            pendingKind.set(key, 'U');
            pendingId.set(key, c.id);
          }
        }
        if (edits.length > 0) {
          setText(rel, markup.applyEdits(f.text, edits));
          touched.add(rel);
          changed = true;
        }
      }
    }
    if (changed) { resetSources(); sourceCache.clear(); compCache.clear(); }
    return changed;
  }

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const marked = inferPass(true);
    const done = convertPass(false);
    if (marked || done) continue;
    // Nothing is left to convert first. A nested copy that only a combination of states matches converts before the elements held back by
    // it are inferred, whatever other copies of its element stay copies (UI-WEB-197, UI-WEB-232); a nested copy that stays a copy holds them
    // back no longer, and they are inferred now.
    if (convertPass(true)) continue;
    if (inferPass(false)) continue;
    // The single states and the inference have settled: the copies they leave are compared with the sets (UI-WEB-232). A copy so
    // converted may change a sample that an enclosing copy of an earlier file is compared with (the sample file comes later), so that
    // copy matches only in a later round: the rounds go on until nothing changes.
    if (!convertPass(true)) break;
  }

  // UI-WEB-326: one notice per withheld sample whose element has an unmatched copy in the scope; no finding, counted nowhere.
  const unmatchedIds = new Set([...pendingKind.entries()].filter(([k, v]) => v === 'U' && pending.has(k)).map(([k]) => pendingId.get(k)));
  const notices = withheld.filter((w) => unmatchedIds.has(w.id)).map((w) => `CONVERT-MARKS-OUT-OF-SCOPE ${w.rel} ${w.id} ${w.state}`);
  // UI-WEB-587: a withheld mark is a notice of its own, counted nowhere.
  const withheldMarks = [...banned.marks.values()].map((b) => `CONVERT-MARK-WITHHELD ${b.line} ${b.reason}`);
  const lines = [...markLines, ...copyLines, ...pending.values(), ...inferAmbiguity, ...unparsable, ...notices, ...withheldMarks].sort(cmp);
  const E = markedIds.size;
  const U = [...pendingKind.entries()].filter(([k, v]) => v === 'U' && pending.has(k)).length + unparsable.length;
  const A = [...pendingKind.entries()].filter(([k, v]) => v === 'A' && pending.has(k)).length + inferAmbiguity.length;
  lines.push(`ui-web-embed: convert${dryRun ? ' --dry-run' : ''} ${E} elements marked, ${converted} copies converted, ${U} unmatched, ${A} ambiguous`);
  const writes = [];
  for (const rel of during(touched, fileAt)) { if (!inScope(rel)) continue; const text = loadFile(rel).text; if (text !== original.get(rel)) writes.push({ rel, text }); }
  return { code: U + A === 0 ? 0 : 1, lines, writes, journal, original };
}

// ---------------------------------------------------------------------------
// The invariant of the run (UI-WEB-585 to UI-WEB-587)
// ---------------------------------------------------------------------------

// The finding without the line number, the identity of UI-WEB-585.
const keyOfFinding = (line) => line.replace(/:\d+ /, ' ');
const countOf = (lines) => lines.reduce((m, l) => m.set(keyOfFinding(l), (m.get(keyOfFinding(l)) || 0) + 1), new Map());
// The reason `check: <code> line <n> <ID>` of a finding, as UI-WEB-368 reads one; a line that names no element takes `id`.
function reasonOf(line, id) {
  const m = /^(\S+) .*?:(\d+) (\S+)/.exec(line);
  if (m === null) return `check: ${line.split(' ')[0]} line 1 ${id}`;
  const named = /^EMBED-(CLOSED|OPEN|NODE)-SLOT$/.test(m[1]) ? id : m[3];
  return `check: ${m[1]} line ${m[2]} ${named}`;
}

// The sample `text` without the marks `list` on the element `fe` of the file.
function unmark(text, fe, list) {
  const e = markup.elements(text)[fe];
  const edits = [];
  const spanNamed = (name) => e.spans.find((s) => s.name === name);
  const drop = (s) => {
    let from = s.start;
    while (from > e.start && isWsChar(text[from - 1])) from--;
    edits.push({ start: from, end: s.end, insert: '' });
  };
  const slot = spanNamed('data-ds-slot');
  if (slot !== undefined && list.some((m) => m.kind === 'slot' && m.name === markup.htmlTrim(e.attrs.get('data-ds-slot')))) drop(slot);
  const ts = spanNamed('data-ds-text');
  if (ts !== undefined) {
    const gone = new Set(list.filter((m) => m.kind !== 'slot').map((m) => m.name));
    const have = e.attrs.get('data-ds-text').split(/[ \t\n\r\f]+/).filter((x) => x !== '');
    const kept = have.filter((x) => !gone.has(x));
    if (kept.length === 0) drop(ts);
    else if (kept.length < have.length) edits.push({ start: ts.start, end: ts.end, insert: `data-ds-text="${kept.join(' ')}"` });
  }
  return markup.applyEdits(text, edits);
}

// The texts of the run with the marks and copies of the sets undone: the copies from the last one back, then the marks.
function without(env, written, journal, goneMarks, goneCopies) {
  const texts = new Map(written);
  for (let i = journal.copies.length - 1; i >= 0; i--) {
    const c = journal.copies[i];
    if (!goneCopies.has(c)) continue;
    env.on(c.rel, () => {
      const text = texts.get(c.rel);
      const els = markup.elements(text);
      const edits = c.tags.filter((t) => text.slice(els[t.idx].start, els[t.idx].tagEnd) === t.after).map((t) => ({ start: els[t.idx].start, end: els[t.idx].tagEnd, insert: t.before }));
      texts.set(c.rel, markup.applyEdits(text, edits));
    });
  }
  const byPlace = new Map();
  for (const unit of goneMarks) {
    for (const m of unit) {
      const at = `${m.rel}#${m.fe}`;
      if (!byPlace.has(at)) byPlace.set(at, []);
      byPlace.get(at).push(m);
    }
  }
  for (const list of env.during(byPlace.values(), (l) => env.whereOf(l[0].rel))) texts.set(list[0].rel, unmark(texts.get(list[0].rel), list[0].fe, list));
  return texts;
}

// The last entry of `list` without which `clears` of the entries from it on is true, by bisection; null when removing all of them does not.
function culprit(list, clears) {
  if (list.length === 0 || !clears(list)) return null;
  let lo = 1;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (clears(list.slice(list.length - mid))) hi = mid; else lo = mid + 1;
  }
  return list[list.length - lo];
}

// The finding `line` of `check` on the texts `written`, with the line of its file as read.
function findingAsRead(env, written, original, line) {
  const m = /^(\S+ (.*?):)(\d+) (\S+)(.*)$/.exec(line);
  if (m === null || !written.has(m[2])) return line;
  const read = (text) => ({ text, els: markup.elements(text) });
  return env.on(m[2], () => `${m[1]}${findingLine(read(original.get(m[2])), read(written.get(m[2])), Number(m[3]), m[4])} ${m[4]}${m[5]}`);
}

// Withholds what makes the findings `added`, one finding at a time in byte order (UI-WEB-586): of marks and copies refused only together, the
// latest goes. Marks are asked before copies. Each probe is the code of `check` on the file the finding names. Fills `banned`.
function withhold(env, result, added, before, banned) {
  const written = new Map(result.writes.map((w) => [w.rel, w.text]));
  const { journal, original } = result;
  // The reason of the finding `line`, at the line of its file as read (UI-WEB-368).
  const reason = (line, id) => reasonOf(findingAsRead(env, written, original, line), id);
  // The marks in the order of UI-WEB-586, the optional entry of several samples being one.
  const units = new Map();
  for (const m of journal.marks.slice().sort((a, b) => cmpText(a.id, b.id) || a.order - b.order || cmpText(a.rel, b.rel) || a.fe - b.fe)) {
    const k = m.optional ? `${m.id}\0${m.name}` : m.key;
    if (!units.has(k)) units.set(k, []);
    units.get(k).push(m);
  }
  const marks = [...units.values()];
  const goneMarks = new Set();
  const goneCopies = new Set();
  const relOf = (line) => /^\S+ (.*?):\d+ /.exec(line);
  for (const line of env.during(added.slice().sort(cmpText), (l) => (relOf(l) === null ? null : env.whereOf(relOf(l)[1])))) {
    const rel = relOf(line);
    const only = rel === null ? null : new Set([rel[1]]);
    const key = keyOfFinding(line);
    const clear = (moreMarks, moreCopies) => {
      const texts = without(env, written, journal, new Set([...goneMarks, ...moreMarks]), new Set([...goneCopies, ...moreCopies]));
      return (countOf(env.checkTree(texts, only)).get(key) || 0) <= (before.get(key) || 0);
    };
    while (!clear([], [])) {
      const restMarks = marks.filter((u) => !goneMarks.has(u));
      const restCopies = journal.copies.filter((c) => !goneCopies.has(c));
      let mark = culprit(restMarks, (l) => clear(l, []));
      let copy = mark !== null ? null : culprit(restCopies, (l) => clear([], l));
      if (mark === null && copy === null) {
        const both = [...restMarks.map((u) => ({ u })), ...restCopies.map((c) => ({ c }))];
        const hit = culprit(both, (l) => clear(l.filter((x) => x.u).map((x) => x.u), l.filter((x) => x.c).map((x) => x.c)));
        if (hit === null) return;
        mark = hit.u || null;
        copy = hit.c || null;
      }
      if (mark !== null) {
        goneMarks.add(mark);
        for (const m of mark) banned.marks.set(m.key, { line: m.line, id: m.id, kind: m.kind, name: m.name, state: m.state, optional: m.optional, reason: reason(line, m.id) });
      } else {
        goneCopies.add(copy);
        banned.copies.set(copy.key, reason(line, copy.id));
      }
    }
  }
}

// `convert` (UI-WEB-585): the run is made, its whole result is judged once by the code of `check`, and only where that adds a failing finding are
// the marks and copies behind it withheld and the run made again.
function convert(env) {
  const banned = { marks: new Map(), copies: new Map() };
  const needed = new Map();
  const uses = new Map(); // copy -> what it used in the run that last converted it
  let before = null;
  for (;;) {
    env.reset();
    const result = convertOnce(env, banned, needed);
    if (result.writes.length === 0) return result;
    const after = env.checkTree(new Map(result.writes.map((w) => [w.rel, w.text])), null);
    if (after.length === 0) return result;
    if (before === null) before = countOf(env.checkTree(new Map(), null));
    const seen = new Map();
    // Drift is left out: it is what the first `refresh` clears (UI-WEB-585), and each instance the run writes is accepted on its own (UI-WEB-589).
    const added = after.filter((l) => !l.startsWith('EMBED-DRIFT ')).filter((l) => {
      const k = keyOfFinding(l);
      seen.set(k, (seen.get(k) || 0) + 1);
      return seen.get(k) > (before.get(k) || 0);
    });
    if (added.length === 0) return result;
    const had = banned.marks.size + banned.copies.size;
    withhold(env, result, added, before, banned);
    // Never a silent write of what `check` refuses: a finding that nothing of the run explains stops the run with nothing written.
    if (banned.marks.size + banned.copies.size === had) throw env.stop(`convert: nothing is written: the run would add a finding of check that no mark and no copy of it explains: ${findingAsRead(env, new Map(result.writes.map((w) => [w.rel, w.text])), result.original, added[0])}`);
    // A copy that converted only with withheld marks stays a copy with the reason of one of those, the first in byte order (UI-WEB-587).
    for (const u of result.journal.uses) uses.set(u.key, u);
    const marks = [...banned.marks.values()].sort((x, y) => env.helpers.cmp(x.reason, y.reason));
    // The uses of withheld marks, each with the first reason in byte order that fits it; a copy needs its own and those of the copies inside it.
    const hits = [...uses.values()].map((u) => ({ ...u, at: marks.findIndex((b) => u.needs.some((n) => isUseOf(n, b))) })).filter((u) => u.at >= 0);
    for (const c of uses.values()) {
      const at = hits.reduce((min, h) => (h.rel === c.rel && h.idx >= c.idx && h.idx <= c.last && (min < 0 || h.at < min) ? h.at : min), -1);
      if (at >= 0) needed.set(c.key, marks[at].reason);
    }
  }
}

// Whether the use `u` of a mark by a copy is a use of the withheld mark `b`: the same element, kind and name, in a state the copy is of (or the
// optional entry, one mark of all states).
const isUseOf = (u, b) => u.id === b.id && (u.kind === 'slot') === (b.kind === 'slot') && u.name === b.name && (b.optional || u.states.includes(b.state));

// Whether `own`, the expansion of the element `el` of the parsed `file`, equals it but for insignificant whitespace (UI-WEB-210, UI-WEB-216).
function sameButWhitespace(file, own, el) {
  let els;
  try { els = markup.elements(own); } catch (err) { if (err instanceof markup.ParseError) return false; throw err; }
  return els.length > 0 && canon({ text: own, els }, 0) === canon(file, el.index);
}

module.exports = { convert, nodesOf, sameButWhitespace };
