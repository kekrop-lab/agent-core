// ui-web-embed-hints.cjs — what ui-web-embed.cjs says about a mark beside a finding or a write (facts UI-WEB-665 to UI-WEB-669). It owns:
//   - the tail of `EMBED-STATE-INDISTINCT`: a closed slot, tried in memory on every state sample of the element that has the slot;
//   - the tail of `EMBED-DRIFT`: a node slot, tried in memory on every state sample that has the node and on the instance, or the name of the
//     node slot the sample already records, tried on the instance alone;
//   - the `EMBED-NESTED-STATE` line: which nested instances `refresh` gives another state.
// It owns no finding, no exit status and no written byte: a trial changes texts held in memory only, and a trial that throws leaves the finding
// without a tail. It runs only for a finding that is printed, so a clean project pays nothing. A tail is printed only when the trial leaves no
// failing finding that was not there before (UI-WEB-670).
//
// The caller hands in `env`, the readers of one run (see `tools` in ui-web-embed.cjs).

'use strict';

// A map over `base` that keeps what is set in it to itself and hides the keys `hidden` accepts, so a trial reads the run's caches and
// leaves nothing in them.
class Layer {
  constructor(base, hidden) { this.base = base; this.hidden = hidden; this.own = new Map(); }
  has(k) { return this.own.has(k) || (!this.hidden(k) && this.base.has(k)); }
  get(k) { return this.own.has(k) ? this.own.get(k) : (this.hidden(k) ? undefined : this.base.get(k)); }
  set(k, v) { this.own.set(k, v); return this; }
}

function hintsOf(env) {
  const { markup, hasDs, tagIdOf, tokens, elementPaths } = env;
  const SLOT = 'data-ds-slot';
  const CLOSED = 'data-ds-closed-slot';
  const STATE = 'data-ds-state';
  const oneLine = (t) => String(t).replace(/[\r\n\v\f\u0085\u2028\u2029]+/g, ' ');

  // The caches of the trials, kept by what a trial changes: many findings of one element ask for the same changed samples.
  const trials = new Map();
  const trialOf = (id, edits) => {
    const key = `${id}\0${JSON.stringify([...edits].map(([rel, list]) => [rel, list.map((e) => [e.start, e.insert])]).sort())}`;
    let trial = trials.get(key);
    if (trial === undefined) {
      const texts = new Map([...edits].map(([rel, list]) => [rel, env.parseFile(rel, markup.applyEdits(env.loadFile(rel).text, list))]));
      const own = (k) => k.startsWith(`${id}\0`);
      const caches = env.freshCaches((base) => new Layer(base, () => false), (base) => new Layer(base, own));
      for (const [rel, file] of texts) caches.loaded.set(rel, file);
      trial = { caches, found: undefined };
      trials.set(key, trial);
    }
    return trial;
  };
  // Runs `fn` with the files of `edits` (rel -> edits of the text) in place, the samples of the element `id` read anew.
  const onTrial = (id, edits, fn) => env.withCaches(trialOf(id, edits).caches, fn);
  // The failing findings of the state samples of `id` with `edits` in place (UI-WEB-670).
  const foundWith = (id, edits) => {
    const trial = trialOf(id, edits);
    if (trial.found === undefined) trial.found = env.withCaches(trial.caches, () => env.failingOf(id));
    return trial.found;
  };
  // Whether every line of `after` was in `before`, as often.
  const nothingNew = (before, after) => {
    const left = new Map();
    for (const l of before) left.set(l, (left.get(l) || 0) + 1);
    return after.every((l) => {
      const n = left.get(l) || 0;
      left.set(l, n - 1);
      return n > 0;
    });
  };
  // The edit that writes the attribute at the offset `at`, and the offset behind the last attribute of the start tag of `el`.
  const attrEdit = (at, attr, value) => ({ start: at, end: at, insert: ` ${attr}="${value}"` });
  const tagTail = (text, el) => el.spans.reduce((hi, x) => Math.max(hi, x.end), markup.nameEnd(text, el));
  const addEdit = (edits, rel, edit) => {
    if (!edits.has(rel)) edits.set(rel, []);
    if (!edits.get(rel).some((e) => e.start === edit.start)) edits.get(rel).push(edit);
  };
  const srcPaths = (src) => elementPaths(src.els, 0, env.sampleSkip(src.els, src.marks.tplTopIdx));
  const byPath = (paths) => new Map([...paths].map(([i, p]) => [p, i]));
  const ownerOf = (els) => {
    const owner = new Int32Array(els.length);
    els.forEach((e, i) => { owner[i] = hasDs(e) ? i : (e.parent >= 0 ? owner[e.parent] : -1); });
    return owner;
  };
  const nidOf = (els, i) => {
    let p = i;
    while (p >= 0 && !hasDs(els[p])) p = els[p].parent;
    return p < 0 ? null : tagIdOf(els[p].attrs.get('data-ds'));
  };
  // The element of the source `source` at the place of the element `i` of the source `src`, where `is` accepts it, else undefined: the one
  // at the same path, else the one the composition of states pairs with it.
  const placeIn = (source, src, i, is) => {
    if (source === src) return i;
    const same = byPath(srcPaths(source)).get(srcPaths(src).get(i));
    if (same !== undefined && is(same)) return same;
    for (const [mine, theirs] of env.pairedElements(source, src)) if (theirs === i && is(mine)) return mine;
    return undefined;
  };
  // The state samples of the element `id` that are sources, as {name, src}.
  const statesOfElement = (id) => env.palette.get(id).states.map((s) => ({ name: s.name, src: env.resolveSample(id, s.name, []) })).filter((s) => s.src.fail === undefined);
  // The sample file `rel` of the element `id`: its root and the elements of the root by their paths, as a source of the file numbers them.
  const sampleFile = (rel, id) => {
    const f = env.loadFile(rel);
    if (f.error) return null;
    const R = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
    if (R === undefined) return null;
    const skip = (i) => (f.owner[i] === R.index && !env.underOwnSlot(f.els, f.owner, i, R.index) ? env.tplSlotName(f.els[i]) : null);
    return { f, R, at: byPath(elementPaths(f.els, R.index, skip)) };
  };

  // ---- EMBED-STATE-INDISTINCT (UI-WEB-665, UI-WEB-666) ----

  // The slot elements of the source `src` that pass through as a mark (UI-WEB-330, UI-WEB-430), in document order.
  const passedSlots = (src) => {
    const { marks } = src;
    const out = [];
    for (const idx of marks.slots.values()) if (marks.through.has(idx)) out.push(idx);
    for (const node of marks.closed) if (node.slot !== null && node.plain !== true) out.push(node.idx);
    return out.sort((a, b) => a - b);
  };
  // The text of the source with the contents of the elements `list` left out.
  const without = (src, list) => {
    const cuts = [];
    for (const e of list.map((i) => src.els[i]).sort((a, b) => a.start - b.start)) {
      if (cuts.length === 0 || e.tagEnd >= cuts[cuts.length - 1].end) cuts.push({ start: e.tagEnd, end: e.closeStart, insert: '' });
    }
    return markup.applyEdits(src.T, cuts);
  };
  const content = (src, i) => src.T.slice(src.els[i].tagEnd, src.els[i].closeStart);
  // The trial of closing the slot at the element `j` of the source `b`: {lines: what `check` then finds, pairs: the indistinct pairs of it},
  // or null where the attribute cannot stand in a state sample that has the slot, or the trial finds what was not there before (UI-WEB-670).
  // Kept per slot, so that the many pairs of one element cost one trial.
  const closings = new Map();
  const closing = (id, b, x) => {
    const key = `${id}\0${b.sample}\0${x.path}`;
    if (!closings.has(key)) closings.set(key, closeSlot(id, b, x));
    return closings.get(key);
  };
  const closeSlot = (id, b, { j, name, nid }) => {
    const edits = new Map();
    for (const { src } of statesOfElement(id)) {
      const isSlot = (i) => src.els[i].attrs.has(SLOT) && markup.htmlTrim(src.els[i].attrs.get(SLOT)) === name && nidOf(src.els, i) === nid;
      const i = placeIn(src, b, j, isSlot);
      if (i === undefined || !isSlot(i)) continue;
      const s = sampleFile(src.sample, id);
      const at = s === null ? undefined : s.at.get(srcPaths(src).get(i));
      if (at === undefined) return null;
      const e = s.f.els[at];
      if (!e.attrs.has(SLOT) || markup.htmlTrim(e.attrs.get(SLOT)) !== name) return null;
      // Behind the record of the slot, where the expansion writes it.
      if (!e.attrs.has(CLOSED)) addEdit(edits, src.sample, attrEdit(e.spans.find((a) => a.name === SLOT).end, CLOSED, name));
    }
    const lines = foundWith(id, edits);
    if (!nothingNew(foundWith(id, new Map()), lines)) return null;
    const pairs = new Set(lines.filter((l) => l.startsWith('EMBED-STATE-INDISTINCT ')).map((l) => l.split(' ').slice(2).join(' ')));
    return { pairs };
  };

  function indistinct(id, s1, s2) {
    const a = env.resolveSample(id, s1, []);
    const b = env.resolveSample(id, s2, []);
    if (a.fail !== undefined || b.fail !== undefined || a.T === b.T) return '';
    const atA = byPath(srcPaths(a));
    const pathsB = srcPaths(b);
    const slots = [];
    for (const j of passedSlots(b)) {
      const path = pathsB.get(j);
      const i = atA.get(path);
      const name = markup.htmlTrim(b.els[j].attrs.get(SLOT));
      if (i === undefined || !a.els[i].attrs.has(SLOT) || markup.htmlTrim(a.els[i].attrs.get(SLOT)) !== name) continue;
      // The slot element may be the nested root itself.
      slots.push({ i, j, path, name, nid: nidOf(b.els, j) });
    }
    // Samples that differ outside every such slot cannot get a tail, whatever a trial says: the cheap test goes first.
    if (slots.length === 0 || without(a, slots.map((x) => x.i)) !== without(b, slots.map((x) => x.j))) return '';
    const clearing = slots.filter((x) => {
      // Equal content stays equal when it becomes part of the state.
      if (content(a, x.i) === content(b, x.j)) return false;
      const trial = closing(id, b, x);
      return trial !== null && !trial.pairs.has(`${id} ${s1} ${s2}`);
    });
    if (clearing.length === 0 || without(a, clearing.map((x) => x.i)) !== without(b, clearing.map((x) => x.j))) return '';
    const { name, nid } = clearing[0];
    const where = clearing.length === 1 ? `inside slot "${name}" of ${nid}` : `inside ${clearing.length} slots, the first "${name}" of ${nid}`;
    return `; the samples differ only ${where}: ${CLOSED}="${name}" on it, directly behind data-ds-slot, in every state sample makes that content part of the state`;
  }

  // ---- the nested instances of another state, in two texts of one instance ----

  const parsed = (text) => {
    const els = markup.elements(text);
    return { els, owner: ownerOf(els) };
  };
  const statesOf = (e) => [...new Set(tokens(e.attrs.get(STATE)))].sort().join(' ');
  // The nested instances of `before` whose element stands at the same place in `after` and names other states there, as {i, e, x}: `i` the
  // index in `before`, `e` and `x` the two elements. `skip(e)` leaves an element out.
  const changed = (before, after, marks, skip) => {
    const paths = (p) => elementPaths(p.els, 0, env.instSkip(p.els, p.owner, 0, marks.tplTop, marks.tplNames));
    const at = byPath(paths(after));
    const mine = paths(before);
    const out = [];
    for (let i = 1; i < before.els.length; i++) {
      const e = before.els[i];
      if (!hasDs(e) || !e.attrs.has(STATE) || skip(e)) continue;
      const x = after.els[at.get(mine.get(i))];
      if (x === undefined || !hasDs(x) || !x.attrs.has(STATE) || tagIdOf(x.attrs.get('data-ds')) !== tagIdOf(e.attrs.get('data-ds'))) continue;
      if (statesOf(e) !== statesOf(x)) out.push({ i, path: mine.get(i), e, x });
    }
    return out;
  };

  // ---- EMBED-NESTED-STATE (UI-WEB-669) ----

  // The line without its place for the instance whose text `current` becomes `final`, or ''. `kept` holds the ranges [from, to) of
  // `current` that are fills the expansion keeps.
  function nestedState(id, current, final, marks, kept) {
    const list = changed(parsed(current), parsed(final), marks, (e) => kept.some(([lo, hi]) => e.start >= lo && e.start < hi));
    if (list.length === 0) return '';
    const { e, x } = list[0];
    const more = list.length > 1 ? ` (first of ${list.length})` : '';
    return `${id} ${tagIdOf(e.attrs.get('data-ds'))} "${oneLine(e.attrs.get(STATE))}" "${oneLine(x.attrs.get(STATE))}"${more}`;
  }

  // ---- EMBED-DRIFT (UI-WEB-667, UI-WEB-668) ----

  // `j` is the judgement of the drifted instance: its element and palette entry, its file and element there, its parent, depth, the stack of the
  // run, the sources it read (`states`: [{name, src}]), the one it was expanded from (`src`) and the expansion (`expected`).
  function drift(j) {
    const { inst, file, el, src } = j;
    const current = file.text.slice(el.start, el.end);
    const cur = parsed(current);
    const found = changed(cur, parsed(j.expected), src.marks, () => false);
    const diffs = [];
    let end = 0;
    // What lies in a nested instance of another state belongs to that instance.
    for (const d of found) {
      if (d.e.start < end) continue;
      end = d.e.end;
      diffs.push(d);
    }
    if (diffs.length === 0) return '';
    const marked = (e) => e.attrs.has(SLOT) || e.attrs.has(CLOSED) || e.attrs.has('data-ds-fill');
    for (const d of diffs) {
      const nested = env.palette.get(tagIdOf(d.e.attrs.get('data-ds')));
      const held = tokens(d.e.attrs.get(STATE));
      if (marked(d.e) || nested === undefined || held.length === 0) return '';
      if (held.some((n, i) => !nested.states.some((s) => s.name === n) || held.indexOf(n) !== i)) return '';
    }

    const at = byPath(srcPaths(src));
    const composed = diffs.map((d) => at.get(d.path));
    if (composed.some((c) => c === undefined)) return '';
    const nids = diffs.map((d) => tagIdOf(d.e.attrs.get('data-ds')));
    // The node slots that the sample records on these roots: all of them (the instance takes their names) or none (the tail names a new one).
    const recorded = composed.map((c) => src.marks.nodeSlotOf.get(c));
    const existing = recorded.every((r) => r !== undefined);
    if (!existing && recorded.some((r) => r !== undefined)) return '';
    const states = existing ? j.states : statesOfElement(inst.id);
    let names = recorded;
    if (!existing) {
      // A slot name that no text of the trial holds.
      const texts = [current, ...states.map((s) => s.src.T)];
      names = [];
      for (let n = 1; names.length < diffs.length; n++) {
        const name = `ds-tail-${n}`;
        if (!texts.some((t) => t.includes(name))) names.push(name);
      }
    }

    const edits = new Map();
    const written = new Map();
    for (let k = 0; k < diffs.length; k++) {
      let held = 0;
      for (const { name: state, src: source } of states) {
        const isNode = (i) => hasDs(source.els[i]) && tagIdOf(source.els[i].attrs.get('data-ds')) === nids[k];
        const idx = placeIn(source, src, composed[k], isNode);
        // A state whose sample does not hold the node has nothing to mark.
        if (idx === undefined || !isNode(idx)) continue;
        const sample = sampleFile(source.sample, inst.id);
        const there = sample === null ? undefined : sample.at.get(srcPaths(source).get(idx));
        if (there === undefined) return '';
        const e = sample.f.els[there];
        if (!hasDs(e) || tagIdOf(e.attrs.get('data-ds')) !== nids[k]) return '';
        held++;
        if (existing) {
          if (e.attrs.has(CLOSED) || !e.attrs.has(SLOT) || markup.htmlTrim(e.attrs.get(SLOT)) !== names[k]) return '';
          continue;
        }
        if (marked(e)) return '';
        addEdit(edits, source.sample, attrEdit(tagTail(sample.f.text, e), SLOT, names[k]));
        if (!written.has(state)) written.set(state, []);
        written.get(state).push(names[k]);
      }
      if (held === 0) return '';
    }

    const added = diffs.map((d, k) => attrEdit(tagTail(current, d.e), SLOT, names[k]));
    const text = markup.applyEdits(current, added);
    const before = env.judgeAlone(j, current);
    const nodes = onTrial(inst.id, edits, () => [...written].every(([state, list]) => {
      const one = env.resolveSample(inst.id, state, j.stack);
      return one.fail === undefined && list.every((name) => one.marks.nodeSlots.has(name) || one.marks.ownNodes.some((n) => n.name === name));
    }));
    if (!nodes || !nothingNew(foundWith(inst.id, new Map()), foundWith(inst.id, edits))) return '';
    const after = onTrial(inst.id, edits, () => env.judgeAlone(j, text));
    // The instance no longer drifts, and nothing in it is found that was not found before.
    const drifted = (l) => l.startsWith(`EMBED-DRIFT ${file.rel}:1 ${inst.id} `);
    if (after.some(drifted) || !nothingNew(before, after)) return '';

    const { e, x } = diffs[0];
    const nid = nids[0];
    const two = `holds the state "${oneLine(e.attrs.get(STATE))}", the sample "${oneLine(x.attrs.get(STATE))}"`;
    const one = diffs.length === 1;
    const head = one ? `nested ${nid} ${two}` : `${diffs.length} nested instances hold another state than the sample, the first ${nid} ${two}`;
    const root = one ? 'on its root' : (existing ? 'on the root of the first and the name of its sample on each other' : 'on the root of each, one name each');
    const where = 'behind data-ds-state at the end of the start tag';
    const samples = existing ? 'in this copy' : `in every state sample of ${inst.id} and in this copy`;
    return `; ${head}: ${SLOT}="${existing ? names[0] : '<name>'}" ${root}, ${where}, ${samples} lets a copy choose`;
  }

  // A trial that throws never takes the finding with it, and a line that only informs never takes the write.
  const quiet = (fn) => (...args) => {
    try { return fn(...args); } catch (_) { return ''; }
  };
  return { indistinct: quiet(indistinct), drift: quiet(drift), nestedState: quiet(nestedState) };
}

module.exports = { hintsOf };
