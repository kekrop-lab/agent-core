// ui-web-embed-compose.cjs — the composition of an instance of several states (facts UI-WEB-220 to UI-WEB-223, UI-WEB-228, UI-WEB-355; the candidate states of a copy for `convert`, UI-WEB-231). Not a
// command: it is required by ui-web-embed.cjs, Node core only.
//
// The composed sample is the sample of the base state with the own changes of every named state applied together, like a merge of
// several branches from one common ancestor. The own changes of a state are found by matching its sample with the sample of the base
// state from the root down (UI-WEB-228): the children of two matched nodes are paired in two steps (UI-WEB-355), first by a longest
// common subsequence of tag and class set, then the children left unpaired, within the gaps between the first pairs, by one of tag
// names (a run of text pairs with a run of text in the second step only, the earliest pairing wins a tie); an unpaired child of the
// base is removed by the state, an unpaired child of the state is added by it, at the position after the last paired child before it.
//
// Cost: a tree is built once per sample (linear in its size). The diff of a state against the base is quadratic in the number of
// siblings of one parent at worst (the common prefix of two child lists is skipped, the rest is a table of at most MAX_CELLS cells
// in each of the two steps, past which the sample is refused as too large in step 2, and step 1 is skipped), linear in the rest, and kept per pair of samples. The
// merge of m states is linear in the number of changes times the depth of the tree for the removal check; nothing is exponential in the number of states or nodes.
//
// A conflict is two named states that change one place differently; a place the instance overrides (a text entry, an attribute entry
// or a filled slot, UI-WEB-223) is cleared and the composition goes on with one side, which the override or the fill then replaces.

'use strict';

const markup = require('./ui-web-markup.cjs');

const { nameEnd, removal, applyEdits } = markup;
// A run of HTML white space as regular-expression source, built from the shared class so that the definition lives in one place.
const WS_RUN = `${markup.HTML_SPACE.source}+`;
// The most cells of the table of one pairing; a pair of child lists that needs more is refused (a finding, never a hang).
const MAX_CELLS = 4000000;
const SEP = '\u0000';

// A sample the composition cannot read (an element no end tag closes, a root of another tag): `src` is that sample, `why` says which.
class Unusable extends Error {
  constructor(src, why) { super('unusable sample'); this.src = src; this.why = why; }
}
class TooLarge extends Error {}

const tokens = markup.htmlTokens;

// The white space at the ends of `g` (the HTML one: a no-break space is content) and what lies between.
function splitWs(g) {
  let a = 0;
  while (a < g.length && markup.HTML_SPACE.test(g[a])) a++;
  let b = g.length;
  while (b > a && markup.HTML_SPACE.test(g[b - 1])) b--;
  return { lead: g.slice(0, a), core: g.slice(a, b), trail: g.slice(b) };
}

// The tree of a sample (UI-WEB-228): an element node {kind, el, name, path, lead, idx, children, trail} or a run of text
// {kind: 'text', core, lead, path}. `lead` is the white space before the node and `trail` the white space after the last child, so
// the markup is rebuilt byte for byte from them. A path is `root` and `.<i>` per level, `i` the zero-based index of the child.
const trees = new WeakMap();
function treeOf(src) {
  if (trees.has(src)) return trees.get(src);
  const { T, els } = src;
  const kids = els.map(() => []);
  els.forEach((e, i) => { if (e.parent >= 0) kids[e.parent].push(i); });
  const pathOfEl = new Map();
  const build = (i, path, lead) => {
    const el = els[i];
    if (!el.closed) throw new Unusable(src, 'an element of the sample has no end tag');
    const node = { kind: 'el', el, name: el.name, path, lead, idx: i, children: [], trail: '' };
    pathOfEl.set(i, path);
    if (el.void) return node;
    let pos = el.tagEnd;
    let pending = '';
    const gap = (from, to) => {
      const g = T.slice(from, to);
      if (g === '') return;
      const m = splitWs(g);
      if (m.core === '') { pending += g; return; }
      node.children.push({ kind: 'text', core: m.core, lead: pending + m.lead, path: `${path}.${node.children.length}` });
      pending = m.trail;
    };
    for (const k of kids[i]) {
      gap(pos, els[k].start);
      const child = build(k, `${path}.${node.children.length}`, pending);
      pending = '';
      node.children.push(child);
      pos = els[k].end;
    }
    gap(pos, el.closeStart);
    node.trail = pending;
    return node;
  };
  const tree = { root: build(0, 'root', ''), pathOfEl };
  trees.set(src, tree);
  return tree;
}

// The raw markup of a node of a sample, for a node a state adds.
const rawOf = (src, n) => (n.kind === 'text' ? n.core : src.T.slice(n.el.start, n.el.end));

// The longest common subsequence of two key lists, as pairs [i, j] in order; at each step the earliest pairing wins. A null key equals
// nothing. The agreeing children at the start of both lists are paired without a table; the table of the rest has at most MAX_CELLS cells.
function lcsPairs(ka, kb, skipOverBound = false) {
  const pairs = [];
  let p = 0;
  while (p < ka.length && p < kb.length && ka[p] !== null && ka[p] === kb[p]) { pairs.push([p, p]); p++; }
  const n = ka.length - p;
  const m = kb.length - p;
  if (n === 0 || m === 0) return pairs;
  // Step 1 over the bound is skipped for the pair of nodes (null: no pair found), never refused (UI-WEB-355); a step-2 table is refused.
  if (n * m > MAX_CELLS) { if (skipOverBound) return null; throw new TooLarge(); }
  const w = m + 1;
  // L[i][j]: the length of the longest common subsequence of ka[p+i..] and kb[p+j..]
  const L = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      L[i * w + j] = ka[p + i] !== null && ka[p + i] === kb[p + j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (ka[p + i] !== null && ka[p + i] === kb[p + j] && L[i * w + j] === L[(i + 1) * w + j + 1] + 1) { pairs.push([p + i, p + j]); i++; j++; }
    // On a tie the child of the state is skipped, so the earlier child of the base keeps its partner (the earliest pairing wins).
    else if (L[(i + 1) * w + j] > L[i * w + j + 1]) i++;
    else j++;
  }
  return pairs;
}

// The key of a child in step 1 (UI-WEB-355): its tag name and its class set (as a set: order and repeats ignored); null for a run of text.
const tagClassKey = (n) => (n.kind === 'text' ? null : `${n.name}${SEP}${[...new Set(tokens(n.el.attrs.get('class')))].sort().join(' ')}`);
// The key of a child in step 2 (UI-WEB-228): its tag name, a run of text pairing with a run of text.
const tagKey = (n) => (n.kind === 'text' ? '#' : n.name);

// Pairs the children of two matched nodes (UI-WEB-228, UI-WEB-355): returns, for each child of `B`, the index of its partner in `A` or -1.
// Step 1 aligns the children whose tag and class set both match; step 2 pairs what step 1 left unpaired by tag alone, in each gap
// between two step-1 pairs, so that no two pairs cross. Each table is bounded on its own (UI-WEB-240): a step-1 table over the bound is skipped, a step-2 one is refused.
function align(A, B) {
  const partner = new Array(B.length).fill(-1);
  // A step-1 table over the bound is skipped: all the children are then one gap of step 2, as the tag-only rule paired them.
  const first = lcsPairs(A.map(tagClassKey), B.map(tagClassKey), true) || [];
  for (const [i, j] of first) partner[j] = i;
  // The gaps: the children between one step-1 pair and the next, the last gap ending at the end of both lists.
  let ia = 0;
  let jb = 0;
  for (const [i, j] of [...first, [A.length, B.length]]) {
    const ga = A.slice(ia, i);
    const gb = B.slice(jb, j);
    for (const [x, y] of lcsPairs(ga.map(tagKey), gb.map(tagKey))) partner[jb + y] = ia + x;
    ia = i + 1;
    jb = j + 1;
  }
  return partner;
}

const firstSpans = (el) => {
  const m = new Map();
  for (const s of el.spans) if (!m.has(s.name)) m.set(s.name, s);
  return m;
};

// The own changes of the sample `stateSrc` against `baseSrc` (UI-WEB-220):
// {added, removed: root classes, attrs: path -> name -> {kind: set|add|remove, value, text}, texts: path -> text,
//  gone: Set of paths, inserts: `parent\0k` -> {parent, k, nodes, src}, mapEl: element index of the state -> path in the base}.
const diffs = new WeakMap();
function diffOf(baseSrc, stateSrc) {
  let per = diffs.get(stateSrc);
  if (per === undefined) { per = new Map(); diffs.set(stateSrc, per); }
  if (per.has(baseSrc)) return per.get(baseSrc);
  const bt = treeOf(baseSrc);
  const st = treeOf(stateSrc);
  if (bt.root.name !== st.root.name) throw new Unusable(stateSrc, 'the root of the sample has another tag than the root of the base sample');
  const d = { added: [], removed: new Set(), attrs: new Map(), texts: new Map(), gone: new Set(), inserts: new Map(), mapEl: new Map() };

  const bClasses = tokens(bt.root.el.attrs.get('class'));
  const sClasses = tokens(st.root.el.attrs.get('class'));
  const bSet = new Set(bClasses);
  const sSet = new Set(sClasses);
  for (const c of sClasses) if (!bSet.has(c) && !d.added.includes(c)) d.added.push(c);
  for (const c of bClasses) if (!sSet.has(c)) d.removed.add(c);

  const walk = (b, s, isRoot) => {
    d.mapEl.set(s.idx, b.path);
    const bs = firstSpans(b.el);
    const ss = firstSpans(s.el);
    const here = new Map();
    for (const [name, bspan] of bs) {
      if (isRoot && name === 'class') continue;
      const sspan = ss.get(name);
      if (sspan === undefined) here.set(name, { kind: 'remove', value: null, text: null });
      else if (b.el.attrs.get(name) !== s.el.attrs.get(name)) here.set(name, { kind: 'set', value: s.el.attrs.get(name), text: stateSrc.T.slice(sspan.start, sspan.end) });
    }
    for (const [name, sspan] of ss) {
      if (isRoot && name === 'class') continue;
      if (!bs.has(name)) here.set(name, { kind: 'add', value: s.el.attrs.get(name), text: stateSrc.T.slice(sspan.start, sspan.end) });
    }
    if (here.size > 0) d.attrs.set(b.path, here);
    const partner = align(b.children, s.children);
    const matched = new Uint8Array(b.children.length);
    let last = -1;
    s.children.forEach((sc, j) => {
      const bi = partner[j];
      if (bi < 0) {
        const key = `${b.path}${SEP}${last + 1}`;
        if (!d.inserts.has(key)) d.inserts.set(key, { parent: b.path, k: last + 1, nodes: [], src: stateSrc });
        d.inserts.get(key).nodes.push(sc);
        return;
      }
      matched[bi] = 1;
      last = bi;
      const bc = b.children[bi];
      if (sc.kind === 'text') { if (bc.core !== sc.core) d.texts.set(bc.path, sc.core); } else walk(bc, sc, false);
    });
    b.children.forEach((bc, i) => { if (matched[i] === 0) d.gone.add(bc.path); });
  };
  walk(bt.root, st.root, true);
  per.set(baseSrc, d);
  return d;
}

// The paths that `path` lies on, itself last: root, root.1, root.1.0.
function* prefixes(path) {
  for (let i = path.indexOf('.'); i >= 0; i = path.indexOf('.', i + 1)) yield path.slice(0, i);
  yield path;
}

const push = (map, key, x) => { if (map.has(key)) map.get(key).push(x); else map.set(key, [x]); };

// The start tag of `n` of the base with the attribute changes `attrs` (name -> change) and, for the root, the class list `classes`
// (null when no class changes). An attribute that is set keeps its place, a removed one goes with the white space before it, new ones
// follow the last attribute in the order of the map (UI-WEB-221).
function startTagOf(T, n, attrs, classes) {
  const el = n.el;
  const origin = el.start;
  const first = firstSpans(el);
  const edits = [];
  let adds = '';
  const cs = first.get('class');
  if (classes !== null) {
    const value = classes.join(' ');
    if (cs === undefined) adds += ` class="${value}"`;
    else if (cs.valueEnd === cs.valueStart) edits.push({ start: cs.end - origin, end: cs.end - origin, insert: `="${value}"` });
    else {
      const q = T[cs.valueStart] === '"' || T[cs.valueStart] === "'" ? T[cs.valueStart] : '"';
      edits.push({ start: cs.valueStart - origin, end: cs.valueEnd - origin, insert: `${q}${value}${q}` });
    }
  }
  for (const [name, ch] of attrs) {
    if (ch.kind === 'add') { adds += ` ${ch.text}`; continue; }
    const sp = first.get(name);
    if (ch.kind === 'set') edits.push({ start: sp.start - origin, end: sp.end - origin, insert: ch.text });
    else { const r = removal(T, el, sp); edits.push({ start: r.start - origin, end: r.end - origin, insert: '' }); }
  }
  if (adds !== '') {
    const point = el.spans.length > 0 ? el.spans[el.spans.length - 1].end : nameEnd(T, el);
    edits.push({ start: point - origin, end: point - origin, insert: adds });
  }
  return applyEdits(T.slice(origin, el.tagEnd), edits);
}

// The root classes of a composition: those of the base that no state removes, then the added ones, state by state (UI-WEB-221); null
// when no state changes a class. One function for the composition and for `convert`, which needs the list where no text is composed.
function rootClassChange(rootEl, diffList) {
  const removedClasses = new Set();
  const addedClasses = [];
  for (const d of diffList) {
    for (const c of d.removed) removedClasses.add(c);
    for (const c of d.added) if (!addedClasses.includes(c)) addedClasses.push(c);
  }
  return removedClasses.size === 0 && addedClasses.length === 0
    ? null
    : [...tokens(rootEl.attrs.get('class')).filter((c) => !removedClasses.has(c)), ...addedClasses];
}

// The root classes of the composition of `srcs` (the samples of the named states, in the order of the palette) against `baseSrc`, with
// no text composed: {classes} or {large} / {unusable}.
function composedClasses(baseSrc, srcs) {
  try {
    const bt = treeOf(baseSrc);
    const list = rootClassChange(bt.root.el, srcs.map((s) => diffOf(baseSrc, s)));
    return { classes: list === null ? tokens(bt.root.el.attrs.get('class')) : list };
  } catch (e) {
    if (e instanceof Unusable) return { unusable: true };
    if (e instanceof TooLarge) return { large: true };
    throw e;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------
// The candidate states of a copy (UI-WEB-231): found from the copy and the own changes of the states, no composition built.
// ---------------------------------------------------------------------------------------------------------------------------------

// The own changes of the copy `T` (the markup of one element) against the base sample, read as those of a state are: {classes: its
// root classes, d}, or null when it cannot be read (a parse error, an element no end tag closes, another root tag), or {large}.
function readCopy(baseSrc, T) {
  let els;
  try { els = markup.elements(T); } catch (e) { if (e instanceof markup.ParseError) return null; throw e; }
  if (els.length === 0) return null;
  try {
    return { classes: tokens(els[0].attrs.get('class')), d: diffOf(baseSrc, { T, els }) };
  } catch (e) {
    if (e instanceof Unusable) return null;
    if (e instanceof TooLarge) return { large: true };
    throw e;
  }
}

// The places that a mark in the base sample or in the sample of the state lets an instance override (UI-WEB-223), as paths of the base.
function markedPlaces(baseSrc, stateSrc, d) {
  const bt = treeOf(baseSrc);
  const content = new Set();
  const attr = new Set();
  for (const [src, pathOf] of [[baseSrc, (i) => bt.pathOfEl.get(i)], [stateSrc, (i) => d.mapEl.get(i)]]) {
    for (const [entry, t] of src.marks.texts) {
      const p = pathOf(t.idx);
      if (p === undefined) continue;
      const at = entry.indexOf('@');
      if (at < 0) content.add(p); else attr.add(`${p}${SEP}${entry.slice(at + 1)}`);
    }
    for (const idx of src.marks.slots.values()) {
      const p = pathOf(idx);
      if (p !== undefined) content.add(p);
    }
    // An owned attribute is a place the instance sets whatever the sample writes (UI-WEB-254).
    for (const [idx, names] of src.marks.owned) {
      const p = pathOf(idx);
      if (p !== undefined) for (const n of names) attr.add(`${p}${SEP}${n}`);
    }
    // The marks of the nested instances inside the fill of a closed slot are places of the element as well (UI-WEB-430, UI-WEB-434): a change
    // of a state at one of them is the instance's value in a copy, as at a mark on the own markup, so it is judged for no state of a set.
    for (const m of src.marks.closed || []) {
      const p = pathOf(m.idx);
      if (p === undefined) continue;
      for (const entry of m.entries) {
        const at = entry.indexOf('@');
        if (at < 0) content.add(p); else attr.add(`${p}${SEP}${entry.slice(at + 1)}`);
      }
      if (m.slot !== null) content.add(p);
      if (m.owned !== null) for (const n of m.owned) attr.add(`${p}${SEP}${n}`);
    }
  }
  return { content, attr };
}

// The places of an element of a sample that its marks leave to the instance (UI-WEB-458): {attrs: the names of the attributes whose value
// and presence are the instance's (an `<name>@<attr>` entry, an owned attribute), content: 'text' | 'slot' | null}. Kept per sample.
const frees = new WeakMap();
function freeOf(src, idx) {
  let per = frees.get(src);
  if (per === undefined) {
    per = new Map();
    const at = (i) => { if (!per.has(i)) per.set(i, { attrs: new Set(), content: null }); return per.get(i); };
    const marks = src.marks || {};
    for (const [entry, t] of marks.texts || []) {
      const cut = entry.indexOf('@');
      if (cut < 0) at(t.idx).content = 'text'; else at(t.idx).attrs.add(entry.slice(cut + 1));
    }
    for (const i of (marks.slots || new Map()).values()) at(i).content = 'slot';
    for (const [i, names] of marks.owned || []) for (const n of names) at(i).attrs.add(n);
    // The marks inside the fill of a closed slot stay the instance's places in a copy of a state (UI-WEB-434), in a node a state inserts as well.
    for (const m of marks.closed || []) {
      for (const entry of m.entries) {
        const cut = entry.indexOf('@');
        if (cut < 0) at(m.idx).content = 'text'; else at(m.idx).attrs.add(entry.slice(cut + 1));
      }
      if (m.slot !== null) at(m.idx).content = 'slot';
      if (m.owned !== null) for (const n of m.owned) at(m.idx).attrs.add(n);
    }
    frees.set(src, per);
  }
  return per.get(idx) || { attrs: new Set(), content: null };
}

// The white space between two siblings as UI-WEB-210 compares it: none between two tags, one space where text is next to it.
const gap = (w, prevTag, nextTag) => (w === '' ? '' : (prevTag && nextTag ? '' : ' '));
const foldWs = (s) => s.replace(new RegExp(WS_RUN, 'g'), ' ');

// Whether the node `cn` of a copy is the node `sn` of the sample `sSrc` of a state as the expansion of an instance would write it for that
// copy (UI-WEB-458 to UI-WEB-460): the text of a text mark, the content of a slot, the value and the presence of an attribute that a
// mark or an owned declaration leaves to the instance are the copy's own; the records of the marks are required of neither; the rest is equal.
function sameNode(sSrc, sn, cn) {
  if (sn.kind !== cn.kind) return false;
  if (sn.kind === 'text') return foldWs(sn.core) === foldWs(cn.core);
  if (sn.name !== cn.name) return false;
  const free = freeOf(sSrc, sn.idx);
  const keep = (n) => [...n.el.attrs].filter(([k]) => !free.attrs.has(k) && !MARK_ATTRS.has(k) && k !== markup.INLINE).map(([k, v]) => [k, foldWs(v)]);
  const a = keep(sn);
  const b = keep(cn);
  if (a.length !== b.length || a.some(([k, v], i) => k !== b[i][0] || v !== b[i][1])) return false;
  if (free.content === 'slot') return true;
  // A text entry stands on an element that holds text only; the instance writes the text of the copy there.
  if (free.content === 'text') return sn.el.attrs.has(markup.INLINE) || cn.children.every((x) => x.kind === 'text');
  if (sn.children.length !== cn.children.length) return false;
  for (let i = 0; i < sn.children.length; i++) {
    const s = sn.children[i];
    const prevTag = i === 0 || sn.children[i - 1].kind === 'el';
    if (gap(s.lead, prevTag, s.kind === 'el') !== gap(cn.children[i].lead, prevTag, s.kind === 'el')) return false;
    if (!sameNode(sSrc, s, cn.children[i])) return false;
  }
  const last = sn.children[sn.children.length - 1];
  return gap(sn.trail, last === undefined || last.kind === 'el', true) === gap(cn.trail, last === undefined || last.kind === 'el', true);
}

// The nodes that a state inserts at one place against those the copy inserts there (UI-WEB-244, UI-WEB-458): equal in number and one by one.
const sameInsert = (ins, mine) => ins.nodes.length === mine.nodes.length && ins.nodes.every((n, i) => sameNode(ins.src, n, mine.nodes[i]));

// Whether the sample of a state has an own change against the base sample (UI-WEB-220): {changed}, {unusable} when its root is another
// tag than the base root, {large} when the pairing is past the bound. A state with none is never a candidate (UI-WEB-234).
function ownChange(baseSrc, stateSrc) {
  try {
    const d = diffOf(baseSrc, stateSrc);
    return { changed: d.added.length > 0 || d.removed.size > 0 || d.attrs.size > 0 || d.texts.size > 0 || d.gone.size > 0 || d.inserts.size > 0 };
  } catch (e) {
    if (e instanceof Unusable) return { unusable: true };
    if (e instanceof TooLarge) return { large: true };
    throw e;
  }
}

// Whether the copy shows the own changes of the state (UI-WEB-231): {shows, dropped}; `dropped` is the first, in byte order of its text,
// of the places of the changes that do not hold, when the copy shows some of the changes and not all (UI-WEB-461), else null. Shows is
// false too for a state with no own change or an unusable one; {large} when the pairing is past the bound.
function showsChanges(baseSrc, stateSrc, copy) {
  const own = ownChange(baseSrc, stateSrc);
  if (own.large) return { large: true };
  if (!own.changed) return { shows: false, dropped: null };
  const d = diffOf(baseSrc, stateSrc);
  // Every change is judged, none is skipped once one fails: the places that do not hold name the dropped state.
  let holds = 0;
  const fails = [];
  const judge = (ok, place) => { if (ok) holds++; else fails.push(place); };
  const verdict = () => ({ shows: fails.length === 0 && holds > 0, dropped: holds > 0 && fails.length > 0 ? fails.sort()[0] : null });
  if (d.added.length > 0 || d.removed.size > 0) {
    const have = new Set(copy.classes);
    for (const c of d.added) judge(have.has(c), `class ${c}`);
    for (const c of d.removed) judge(!have.has(c), `class ${c}`);
    return verdict();
  }
  const m = markedPlaces(baseSrc, stateSrc, d);
  const inCover = (path) => { for (const p of prefixes(path)) if (p !== path && m.content.has(p)) return true; return false; };
  const here = copy.d;
  const sig = (ch) => (ch.kind === 'remove' ? '-' : `+${ch.value}`);
  // A change at a marked place is not judged and counts for nothing (UI-WEB-244): a state whose changes all lie there proves nothing
  // about a copy, so it is no candidate (UI-WEB-231) and matches only as a single state. The records of the marks are the expansion's
  // to write, so a change of one is no place either (UI-WEB-459).
  for (const [path, changes] of d.attrs) {
    for (const [name, ch] of changes) {
      // No copy carries `data-ds-text-inline` (UI-WEB-664), so a state that changes it is told by no copy.
      if (MARK_ATTRS.has(name) || name === markup.INLINE || m.attr.has(`${path}${SEP}${name}`) || inCover(path)) continue;
      const mine = here.attrs.has(path) ? here.attrs.get(path).get(name) : undefined;
      judge(mine !== undefined && sig(mine) === sig(ch), `attribute ${path} ${name}`);
    }
  }
  for (const [path, value] of d.texts) {
    if (inCover(path)) continue;
    judge(here.texts.get(path) === value, `text ${path}`);
  }
  for (const path of d.gone) {
    if (inCover(path)) continue;
    judge(here.gone.has(path), `node ${path}`);
  }
  for (const [key, ins] of d.inserts) {
    if (m.content.has(ins.parent) || inCover(ins.parent)) continue;
    const mine = here.inserts.get(key);
    judge(mine !== undefined && sameInsert(ins, mine), `node ${ins.parent}+${ins.k}`);
  }
  return verdict();
}

const MARK_ATTRS = new Set(['data-ds-attr', 'data-ds-text', 'data-ds-slot']);
// UI-WEB-426: the attribute of the sample of an outer element at the slot of a nested instance; it is no mark and no override clears it.
const CLOSED_ATTR = 'data-ds-closed-slot';
// UI-WEB-546, UI-WEB-547: the attribute of the sample that opens the slot of a nested instance inside a closed fill; it composes and conflicts as the closed one.
const OPEN_ATTR = 'data-ds-open-slot';
const SLOT_ATTRS = new Set([CLOSED_ATTR, OPEN_ATTR]);

// The marks of the composed result as {path -> {texts: entries, slot: name | null, owned: declared names | null}}: those of the base
// sample, then each chosen change (`chosen`: [{path, name, ch}]) of a mark attribute applied (UI-WEB-223, UI-WEB-260).
function composedMarks(baseSrc, bt, chosen) {
  const at = new Map();
  const get = (p) => { if (!at.has(p)) at.set(p, { texts: [], slot: null, owned: null }); return at.get(p); };
  for (const [idx, list] of baseSrc.marks.entriesOf) { const p = bt.pathOfEl.get(idx); if (p !== undefined) get(p).texts = [...list]; }
  for (const [idx, name] of baseSrc.marks.slotOf) { const p = bt.pathOfEl.get(idx); if (p !== undefined) get(p).slot = name; }
  for (const [idx, names] of baseSrc.marks.owned) { const p = bt.pathOfEl.get(idx); if (p !== undefined) get(p).owned = [...names]; }
  for (const { path, name, ch } of chosen) {
    const m = get(path);
    const removed = ch.kind === 'remove';
    if (name === 'data-ds-text') m.texts = removed ? [] : tokens(ch.value);
    else if (name === 'data-ds-slot') m.slot = removed ? null : markup.htmlTrim(ch.value);
    else m.owned = removed ? null : tokens(ch.value);
  }
  return at;
}

// The overrides that clear every conflict at a place that a mark of the composed result of `srcs` names (UI-WEB-245): {entries, slots},
// for `convert`. A conflict at a mark attribute itself is found by the composition, so the first change stands in for it here.
function composedCover(baseSrc, srcs) {
  try {
    const bt = treeOf(baseSrc);
    const seen = new Set();
    const chosen = [];
    for (const src of srcs) {
      for (const [path, m] of diffOf(baseSrc, src).attrs) {
        for (const [name, ch] of m) {
          if (!MARK_ATTRS.has(name) || seen.has(`${path}${SEP}${name}`)) continue;
          seen.add(`${path}${SEP}${name}`);
          chosen.push({ path, name, ch });
        }
      }
    }
    const entries = new Set();
    const slots = new Set();
    for (const m of composedMarks(baseSrc, bt, chosen).values()) {
      for (const e of m.texts) entries.add(e);
      if (m.slot !== null) slots.add(m.slot);
    }
    return { entries: [...entries].sort(), slots: [...slots].sort() };
  } catch (e) {
    if (e instanceof Unusable || e instanceof TooLarge) return { entries: [], slots: [] };
    throw e;
  }
}

// The optional entries (UI-WEB-464) among the marks of the base and of the named states, by the place (path) of their element in the base: an
// entry `<name>@<attr>` on an element of its sample that lacks `<attr>`, in the order of the base and then of the states. An optional entry is
// element-wide (UI-WEB-467): it is no change of a state, and a state sample that lacks it does not remove it.
function optionalEntries(baseSrc, bt, named, diffList) {
  const out = new Map();
  const add = (src, pathOf) => {
    for (const [entry, t] of src.marks.texts) {
      const at = entry.indexOf('@');
      if (at < 0 || src.els[t.idx].attrs.has(entry.slice(at + 1))) continue;
      const path = pathOf(t.idx);
      if (path === undefined) continue;
      if (!out.has(path)) out.set(path, []);
      if (!out.get(path).includes(entry)) out.get(path).push(entry);
    }
  };
  add(baseSrc, (i) => bt.pathOfEl.get(i));
  named.forEach(({ src }, si) => add(src, (i) => diffList[si].mapEl.get(i)));
  return out;
}

// The changes of `d` with the optional entries left out of every change of a `data-ds-text` (UI-WEB-467): a change that only adds, removes or
// moves an optional entry is none, and the others keep their other entries. A copy: `d` is kept by the cache of the diffs.
function withoutOptional(d, baseSrc, pathToBase, optional) {
  let attrs = null;
  for (const [path, entries] of optional) {
    const m = d.attrs.get(path);
    const ch = m === undefined ? undefined : m.get('data-ds-text');
    if (ch === undefined) continue;
    const bEl = baseSrc.els[pathToBase.get(path)];
    const baseList = bEl.attrs.has('data-ds-text') ? tokens(bEl.attrs.get('data-ds-text')) : [];
    const stateList = ch.kind === 'remove' ? [] : tokens(ch.value);
    const keep = (l) => l.filter((x) => !entries.includes(x));
    const nb = keep(baseList).join(' ');
    const ns = keep(stateList).join(' ');
    if (attrs === null) attrs = new Map(d.attrs);
    const mine = new Map(attrs.get(path));
    if (nb === ns) mine.delete('data-ds-text');
    else mine.set('data-ds-text', { ...ch, sig: `+${ns}` });
    if (mine.size === 0) attrs.delete(path); else attrs.set(path, mine);
  }
  return attrs === null ? d : { ...d, attrs };
}

// The elements of `otherSrc` that pair with the elements of `aSrc`, as a Map from an element index of `aSrc` to one of `otherSrc` (the pairing of
// UI-WEB-228, `aSrc` standing as the base); an empty Map where the two cannot be paired. `convert` finds the node of a mark in the other states by it.
function pairedElements(aSrc, otherSrc) {
  const out = new Map();
  try {
    const at = treeOf(aSrc);
    const byPath = new Map();
    for (const [idx, path] of at.pathOfEl) byPath.set(path, idx);
    for (const [idx, path] of diffOf(aSrc, otherSrc).mapEl) if (byPath.has(path)) out.set(byPath.get(path), idx);
  } catch (e) {
    if (!(e instanceof Unusable || e instanceof TooLarge)) throw e;
    out.clear();
  }
  return out;
}

// Composes the sample of the base state `baseSrc` with the own changes of the named states `named` ([{name, src}], in the order of the
// palette). `overrides` is {entries: the `data-ds-text` entries the instance overrides, slots: the slots it fills}.
// Returns {text}, or {conflicts: [{place, s1, s2}]} (nothing is composed), or {unusable: src, why}, or {large: true}.
function compose(baseSrc, named, overrides) {
  let diffList;
  try {
    treeOf(baseSrc);
    diffList = named.map(({ src }) => diffOf(baseSrc, src));
  } catch (e) {
    if (e instanceof Unusable) return { unusable: e.src, why: e.why };
    if (e instanceof TooLarge) return { large: true };
    throw e;
  }
  const bt = treeOf(baseSrc);
  const optional = optionalEntries(baseSrc, bt, named, diffList);
  const pathToBase = new Map();
  for (const [idx, path] of bt.pathOfEl) pathToBase.set(path, idx);
  if (optional.size > 0) diffList = diffList.map((d) => withoutOptional(d, baseSrc, pathToBase, optional));

  const attrG = new Map();
  const textG = new Map();
  const insG = new Map();
  const goneBy = new Map();
  diffList.forEach((d, si) => {
    for (const [path, m] of d.attrs) for (const [name, ch] of m) push(attrG, `${path}${SEP}${name}`, { si, ch, path, name });
    for (const [path, value] of d.texts) push(textG, path, { si, value, path });
    for (const path of d.gone) push(goneBy, path, { si });
    for (const [key, ins] of d.inserts) push(insG, key, { si, ins });
  });

  const conflicts = [];
  const seen = new Set();
  const conflict = (place, a, b) => {
    const [x, y] = a < b ? [a, b] : [b, a];
    const k = `${place}${SEP}${x}${SEP}${y}`;
    if (!seen.has(k)) { seen.add(k); conflicts.push({ place, s1: named[x].name, s2: named[y].name }); }
  };
  // The group of changes of one place: equal changes are made once; the first change and the first one that differs from it conflict.
  const judge = (group, sig, place, cleared) => {
    const base = sig(group[0]);
    const other = group.find((g) => sig(g) !== base);
    if (other === undefined) return group[0];
    if (cleared) return group.find((g) => sig(g) !== '-') || group[0];
    conflict(place, group[0].si, other.si);
    return group[0];
  };

  const attrsFinal = new Map();
  // `sig` of a `data-ds-text` change: the list as it stands without its optional entries (withoutOptional), as the change itself keeps their order.
  const attrSig = (g) => (g.ch.sig !== undefined ? g.ch.sig : (g.ch.kind === 'remove' ? '-' : `+${g.ch.value}`));
  // The marks of the composed result (UI-WEB-223, UI-WEB-260): the base's own, then the change the composition makes to the mark
  // attributes `data-ds-attr`, `data-ds-text` and `data-ds-slot` of each element. Only what these name is a place the instance owns or
  // overrides; a mark that a state sample carries and the composition does not keep names nothing. A conflict at a mark attribute
  // itself is cleared by nothing (UI-WEB-258).
  const chosenMarks = [];
  for (const group of attrG.values()) {
    const { path, name } = group[0];
    if (!MARK_ATTRS.has(name)) continue;
    const chosen = judge(group, attrSig, `attribute ${path} ${name}`, false);
    if (!attrsFinal.has(path)) attrsFinal.set(path, new Map());
    attrsFinal.get(path).set(name, chosen.ch);
    chosenMarks.push({ path, name, ch: chosen.ch });
  }
  // The optional entries stand in the composed `data-ds-text` of their element whatever the states write there (UI-WEB-467): after the entries
  // that the composition keeps, those of the optional ones that are not among them.
  for (const [path, entries] of optional) {
    const idx = pathToBase.get(path);
    if (idx === undefined) continue;
    const cur = chosenMarks.find((c) => c.path === path && c.name === 'data-ds-text');
    const texts = cur === undefined ? (baseSrc.marks.entriesOf.get(idx) || []) : (cur.ch.kind === 'remove' ? [] : tokens(cur.ch.value));
    const final = [...texts, ...entries.filter((e) => !texts.includes(e))];
    if (cur === undefined && final.length === texts.length) continue;
    const ch = { kind: baseSrc.els[idx].attrs.has('data-ds-text') ? 'set' : 'add', value: final.join(' '), text: `data-ds-text="${final.join(' ')}"` };
    if (cur !== undefined) cur.ch = ch; else chosenMarks.push({ path, name: 'data-ds-text', ch });
    if (!attrsFinal.has(path)) attrsFinal.set(path, new Map());
    attrsFinal.get(path).set('data-ds-text', ch);
  }
  const placed = composedMarks(baseSrc, bt, chosenMarks);
  const declared = new Map([...placed].filter(([, m]) => m.owned !== null).map(([p, m]) => [p, new Set(m.owned)]));
  // UI-WEB-605: a name listed in the spec is in force on the root whatever the states write in the mark, so it is never a conflict.
  const listed = baseSrc.marks.listed || [];
  if (listed.length > 0) declared.set(bt.root.path, new Set([...(declared.get(bt.root.path) || []), ...listed]));
  // The places the instance overrides: the content of an element named by a text entry or a slot, the attribute named by an
  // `<name>@<attr>` entry, where the composed result carries that mark. A node a state adds has no place in the base.
  const coverContent = new Set();
  const coverAttr = new Set();
  for (const [path, m] of placed) {
    for (const entry of overrides.entries) {
      if (!m.texts.includes(entry)) continue;
      const at = entry.indexOf('@');
      if (at < 0) coverContent.add(path); else coverAttr.add(`${path}${SEP}${entry.slice(at + 1)}`);
    }
    if (m.slot !== null && overrides.slots.includes(m.slot)) coverContent.add(path);
  }
  // Whether `path` lies strictly inside the content of an overridden element.
  const inCover = (path) => {
    for (const p of prefixes(path)) if (p !== path && coverContent.has(p)) return true;
    return false;
  };
  for (const group of attrG.values()) {
    const { path, name } = group[0];
    if (MARK_ATTRS.has(name)) continue;
    const cleared = coverAttr.has(`${path}${SEP}${name}`) || inCover(path) || (declared.has(path) && declared.get(path).has(name));
    const chosen = judge(group, attrSig, `attribute ${path} ${name}`, cleared);
    if (!attrsFinal.has(path)) attrsFinal.set(path, new Map());
    attrsFinal.get(path).set(name, chosen.ch);
  }
  // UI-WEB-426, UI-WEB-428, UI-WEB-546, UI-WEB-547: `data-ds-closed-slot` and `data-ds-open-slot` compose as any attribute (the groups above judge two states that
  // write it differently), and a state that adds it to a slot element or removes it conflicts with any other named state that changes anything inside that element: a
  // combination never closes or reopens a slot while another of its states changes what the slot holds. No override or fill clears it, since an
  // instance cannot fill a closed slot (UI-WEB-429).
  for (const group of attrG.values()) {
    const { path, name } = group[0];
    if (!SLOT_ATTRS.has(name)) continue;
    const within = (p) => p.startsWith(`${path}.`);
    for (const g of group) {
      if (g.ch.kind === 'set') continue;
      diffList.forEach((d, other) => {
        if (other === g.si) return;
        const inside = [...d.texts.keys()].some(within)
          || [...d.gone].some(within)
          || [...d.inserts.values()].some((x) => x.parent === path || within(x.parent))
          || [...d.attrs.keys()].some(within);
        if (inside) conflict(`attribute ${path} ${name}`, g.si, other);
      });
    }
  }
  const textsFinal = new Map();
  for (const group of textG.values()) {
    const { path } = group[0];
    textsFinal.set(path, judge(group, (g) => `+${g.value}`, `text ${path}`, inCover(path)).value);
  }
  const insFinal = new Map();
  const insSig = (g) => g.ins.nodes.map((n) => rawOf(g.ins.src, n)).join('\u0001');
  for (const [key, group] of insG) {
    const { parent, k } = group[0].ins;
    const cleared = coverContent.has(parent) || inCover(parent);
    insFinal.set(key, judge(group, insSig, `node ${parent}+${k}`, cleared).ins);
  }

  // A node that one state removes and another changes (itself or anything in it) is a conflict; two removals of it are none.
  const kept = new Set();
  const changers = [];
  for (const g of attrG.values()) for (const x of g) changers.push({ si: x.si, path: x.path });
  for (const g of textG.values()) for (const x of g) changers.push({ si: x.si, path: x.path });
  for (const g of insG.values()) for (const x of g) changers.push({ si: x.si, path: x.ins.parent });
  for (const c of changers) {
    for (const p of prefixes(c.path)) {
      const removers = goneBy.get(p);
      if (removers === undefined || removers.some((r) => r.si === c.si)) continue;
      if (inCover(p)) kept.add(p); else conflict(`node ${p}`, removers[0].si, c.si);
    }
  }
  if (conflicts.length > 0) return { conflicts };

  const classes = rootClassChange(bt.root.el, diffList);

  const goneFinal = new Set();
  for (const p of goneBy.keys()) if (!kept.has(p)) goneFinal.add(p);
  // The nodes that hold a change: the rest of the base is copied as it is.
  const touched = new Set();
  const touch = (path) => { for (const p of prefixes(path)) touched.add(p); };
  for (const p of attrsFinal.keys()) touch(p);
  for (const p of textsFinal.keys()) touch(p);
  for (const p of goneFinal) touch(p);
  for (const ins of insFinal.values()) touch(ins.parent);
  if (classes !== null) touch('root');

  // The start tag of a nested root at which exactly one state adds attributes: the nested element writes a root in the order of its own expansion, which
  // the sample of that state holds (a sample is read expanded), while the composition appends a new attribute after the last attribute of the base. When
  // the composition holds the same attribute names as that state tag, they stand in its order, whatever the values, so that `check` finds no drift
  // on the nested root (UI-WEB-224). Anything else, such as a state that removes a name or two states that add, keeps the order of the composition.
  const stateRev = new Map();
  const nestedRootTag = (n, composed) => {
    if (n.path === 'root' || !n.el.attrs.has('data-ds') || optional.size > 0) return composed;
    const adders = [];
    diffList.forEach((d, si) => { const m = d.attrs.get(n.path); if (m !== undefined && [...m.values()].some((c) => c.kind === 'add')) adders.push(si); });
    if (adders.length !== 1) return composed;
    const si = adders[0];
    if (!stateRev.has(si)) {
      const rev = new Map();
      for (const [idx, path] of diffList[si].mapEl) rev.set(path, idx);
      stateRev.set(si, rev);
    }
    const idx = stateRev.get(si).get(n.path);
    if (idx === undefined) return composed;
    const sEl = named[si].src.els[idx];
    let mine;
    try { mine = markup.elements(`${composed}</${n.el.name}>`)[0]; } catch (e) { if (e instanceof markup.ParseError) return composed; throw e; }
    if (mine === undefined || mine.name !== sEl.name) return composed;
    const order = sEl.spans.map((x) => x.name);
    const have = new Map(mine.spans.map((x) => [x.name, composed.slice(x.start, x.end)]));
    // Duplicate names, other white space than one space between the attributes, or other names than the state tag holds: the composition stands.
    if (have.size !== mine.spans.length || new Set(order).size !== order.length || order.length !== have.size || !order.every((x) => have.has(x))) return composed;
    for (let i = 1; i < mine.spans.length; i++) if (composed.slice(mine.spans[i - 1].end, mine.spans[i].start) !== ' ') return composed;
    return composed.slice(0, mine.spans[0].start) + order.map((x) => have.get(x)).join(' ') + composed.slice(mine.spans[mine.spans.length - 1].end);
  };
  const T = baseSrc.T;
  const emit = (n) => {
    if (!touched.has(n.path)) return T.slice(n.el.start, n.el.end);
    const start = nestedRootTag(n, startTagOf(T, n, attrsFinal.get(n.path) || new Map(), n.path === 'root' ? classes : null));
    if (n.el.void) return start;
    let out = start;
    for (let k = 0; k <= n.children.length; k++) {
      const ins = insFinal.get(`${n.path}${SEP}${k}`);
      if (ins !== undefined) for (const x of ins.nodes) out += x.lead + rawOf(ins.src, x);
      if (k === n.children.length) break;
      const c = n.children[k];
      if (goneFinal.has(c.path)) continue;
      out += c.lead + (c.kind === 'text' ? (textsFinal.has(c.path) ? textsFinal.get(c.path) : c.core) : emit(c));
    }
    return out + n.trail + T.slice(n.el.closeStart, n.el.end);
  };
  return { text: emit(bt.root) };
}

// The names of the attributes that a state changes on the ROOT of the sample (`class` excluded, it has its own test).
const stateKeys = new WeakMap();
function keysOf(baseSrc, stateSrc) {
  let per = stateKeys.get(stateSrc);
  if (per === undefined) { per = new Map(); stateKeys.set(stateSrc, per); }
  if (per.has(baseSrc)) return per.get(baseSrc);
  const d = diffOf(baseSrc, stateSrc);
  const keys = new Set();
  const rootPath = treeOf(baseSrc).root.path;
  const here = d.attrs.get(rootPath);
  if (here !== undefined) for (const name of here.keys()) keys.add(name);
  per.set(baseSrc, keys);
  return keys;
}

// What every set of the candidates `srcs` that equals the copy must produce, for the pruning of the subsets (UI-WEB-232): the names of
// the attributes the copy changes on its root against the base, at places no mark of the base or of any candidate lets differ. null when
// it cannot be told (no pruning then).
// Why this is a necessary condition. The root of the copy is the root of the base by construction: no pairing of children is involved,
// so the root's attribute difference of the copy against the base is read the same whatever the children are. A set equals the copy only
// when the composed result, the base with the changes of the states of the set, has the copy's attributes on the root at every place
// that no mark of the composed result lets the copy override; an attribute the copy changes there is therefore changed by some state of
// the set. The marks of the base and of all the candidates together are a superset of the marks of the composed result of any subset, so
// a name read as unmarked here is unmarked in every subset's composition: the names required are never more than a match needs.
// Nothing below the root is judged on purpose: the path of a child, a text, a removed child and an insertion position come from the
// pairing of the copy's children with the base's, which the composition of a subset need not reproduce (a state that removes a sibling
// shifts every position after it), so a key there could reject a subset that matches.
function needsOf(baseSrc, srcs, copy) {
  try {
    const attr = new Set();
    for (const src of srcs) for (const a of markedPlaces(baseSrc, src, diffOf(baseSrc, src)).attr) attr.add(a);
    const rootPath = treeOf(baseSrc).root.path;
    const here = copy.d.attrs.get(rootPath);
    const keys = [];
    // A mark attribute is the sample's own: no copy carries `data-ds-attr`, `data-ds-text` or `data-ds-slot`, so the copy always differs from a
    // base root that has one, and no state has to make that difference. They are never a key, or every proper subset would be rejected.
    if (here !== undefined) for (const name of here.keys()) if (!MARK_ATTRS.has(name) && name !== markup.INLINE && !attr.has(`${rootPath}${SEP}${name}`)) keys.push(name);
    return { keys };
  } catch (e) {
    if (e instanceof Unusable || e instanceof TooLarge) return null;
    throw e;
  }
}

// Whether the states `srcs` produce every key that `needs` (of `needsOf`) names: a set that fails this equals no copy of those needs.
function coversNeeds(baseSrc, srcs, needs) {
  if (needs === null) return true;
  try {
    const have = new Set();
    for (const src of srcs) for (const k of keysOf(baseSrc, src)) have.add(k);
    return needs.keys.every((k) => have.has(k));
  } catch (e) {
    if (e instanceof Unusable || e instanceof TooLarge) return true;
    throw e;
  }
}

module.exports = { pairedElements, compose, composedCover, composedClasses, readCopy, ownChange, showsChanges, needsOf, coversNeeds };
