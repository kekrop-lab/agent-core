#!/usr/bin/env node
// ui-web-embed.cjs — keeps the INSTANCES of other elements in the samples current: an instance is an element tagged `data-ds` and
// `data-ds-state` inside the sample of another entity (a button inside a page sample), and it is rebuilt from the SAMPLE of the
// copied element for that state, with the overrides, slot fills and parent classes the instance records. The command reads sample
// files and the palette only: no Storybook, no browser, no module of a framework layer. The specification of record is the facts
// UI-WEB-150 to UI-WEB-187 and UI-WEB-218 to UI-WEB-229, the instance of several states (UI-WEB-3 for the config); where this file and
// that contract differ, the contract wins. An instance that names several states is composed against the base state of its element
// (ui-web-embed-compose.cjs); an instance of one state is expanded from the sample of that state alone, as before.
//
//   node ui-web-embed.cjs refresh [--only <ID>[:<state>]]... [--root <dir>]
//   node ui-web-embed.cjs check   [--only <ID>[:<state>]]... [--elements <file>] [--release] [--root <dir>]
//   node ui-web-embed.cjs convert [--dry-run] [--root <dir>]     (once per project: turns copies without marks into instances,
//                                  UI-WEB-192 to UI-WEB-211; the work is in ui-web-embed-convert.cjs)
//
// In short:
//   - the samples are the files the `sample` pointers of every element, screen and layout name; an instance names its state with
//     `data-ds-state` (UI-WEB-152); a non-empty `data-ds-change` makes it an extension that is never rewritten (UI-WEB-159);
//   - the expansion of an instance is the root element of the sample of its element for its state, byte for byte, with nested
//     instances expanded, the overridden texts (`data-ds-text`) and filled slots (`data-ds-slot`) applied and the parent classes
//     (`data-ds-class`) added to the root (UI-WEB-173 to UI-WEB-180); no condition, loop or expression exists (UI-WEB-185);
//   - `refresh` replaces an instance whole by its expansion; `check` is the same computation that writes nothing: an instance
//     that differs from its expansion in any byte is `EMBED-DRIFT` (a version tag below the current plain integer is the
//     non-failing `DEBT-EMBED-DRIFT` unless `--release`, UI-WEB-164);
//   - an attribute that the sample declares owned (`data-ds-attr`, UI-WEB-247) is the instance's entirely: the expansion keeps the
//     instance's own value or absence and takes nothing of it from the sample (UI-WEB-251, 252, 257); a declaration of a name that a
//     stylesheet reads for the element (a read local to the @scope block of another element does not count, UI-WEB-261), or of class,
//     style, hidden, a data-ds attribute or a text-valued attribute, breaks the rules of the marks (UI-WEB-248 to 250, 261, 262,
//     ui-web-embed-attrs.cjs reads the stylesheets);
//   - a failure is a finding that names the instance and leaves it untouched with everything inside it (UI-WEB-181, 182, 187).
//
// Exit: 0 no finding; 1 a finding; 2 a usage error or a bad config (UI-WEB-154). `--root` is the root of the project.

'use strict';

const fs = require('fs');
const path = require('path');
const { CONFIG_REL, ConfigError, loadConfig } = require('./ui-web-config.cjs');
const linkage = require('../../ui/tooling/ui-linkage.cjs');
const core = require('../../ui/tooling/ui-screenshots-core.cjs');
const markup = require('./ui-web-markup.cjs');
const { VOID, scanSample } = require('./ui-web-class-ownership.cjs');
const { attributeReads } = require('./ui-web-embed-attrs.cjs');
const convertModule = require('./ui-web-embed-convert.cjs');
const { compose: composeSamples } = require('./ui-web-embed-compose.cjs');

const { UsageError, cmp } = linkage;
const NAME = 'ui-web-embed';
// A version token that ui-linkage.cjs reads as a plain integer (its CANONICAL_VERSION_RE): the DEBT condition is judged on it alone.
const CANONICAL_VERSION_RE = /^(?:0|[1-9][0-9]*)$/;
const ID_RE = /^DS-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
// UI-WEB-174: a name, and the text-valued attributes an entry may name.
const NAME_RE = /^[a-z][a-z0-9-]*$/;
const ATTRS = new Set(['value', 'placeholder', 'aria-label', 'title', 'alt']);
// The attributes of the root of a sample that the expansion writes itself (UI-WEB-178, UI-WEB-257).
const OWN_MARKS = ['data-ds-state', 'data-ds-class', 'data-ds-text', 'data-ds-slot', 'data-ds-attr'];
// UI-WEB-248: a name that no sample may declare as an attribute an instance owns, whatever the stylesheets read.
// UI-WEB-264: the kind that a refused name is, in the reason of the finding.
const deniedKind = (n) => (n === 'class' || n === 'style' || n === 'hidden' ? `${n} is never owned by an instance` : (n === 'data-ds' || n.startsWith('data-ds-') ? 'a data-ds attribute is a mark of the layer' : 'a text-valued attribute is overridden with data-ds-text'));
// One line, never empty: the reason ends a finding line (UI-WEB-263).
const oneLine = (t) => String(t).replace(/[\r\n\v\f\u0085\u2028\u2029]+/g, ' ').trim() || 'unusable sample';
const deniedByName = (n) => n === 'class' || n === 'style' || n === 'hidden' || n === 'data-ds' || n.startsWith('data-ds-') || ATTRS.has(n);

// UI-WEB-261, UI-WEB-262: the names that the stylesheets block for one element -> the reads that block each, [{rel, via}] in the order of the
// stylesheets. `sheets` is [{rel, reads}] (`attributeReads` of each file), `styles` the resolved `styles` pointers of the element. A global
// read blocks the name for every element; a local one only for an element whose `styles` hold the file (the element that owns the file and
// every element that extends it). So the result is always a subset of the palette-wide set of names that the sheets read (UI-WEB-262).
function blockedNames(sheets, styles) {
  const mine = new Set(styles);
  const blocked = new Map();
  for (const { rel, reads } of sheets) {
    const seen = new Set();
    for (const r of reads) {
      if (r.local && !mine.has(rel)) continue;
      const key = `${r.name}\0${r.via}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!blocked.has(r.name)) blocked.set(r.name, []);
      blocked.get(r.name).push({ rel, via: r.via });
    }
  }
  return blocked;
}
const NO_ELEMENTS = new Set();
// The deepest nesting of instances that is expanded (UI-WEB-180): the instances inside slot fills of one file, and the samples that embed
// samples, each counted from 1. Deeper is EMBED-TOO-DEEP at the instance, never a crash: the recursion is bounded by it.
const MAX_DEPTH = 32;
// The most characters one instance may expand to (UI-WEB-191). The depth limit alone still allows 2^32 copies of a shared sample, and
// sharing saves recomputation, not output. A real instance is a few kilobytes and a whole page sample some hundreds of kilobytes, so
// one mebicharacter leaves a wide margin; past it the instance is EMBED-TOO-LARGE, untouched, and the work stops where the sum passes it.
const MAX_SIZE = 1048576;

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

// The reader of the attributes that the stylesheets read, shared by the command and by the screenshot job's composition of a combination
// (ui-web-combination.cjs): `readSheets(id)` is the map of UI-WEB-261 for the element `id`, or null when the stylesheets cannot be read.
function sheetReader(root, palette) {
  // UI-WEB-249: the reads of the stylesheets behind the `styles` of every palette element, found once and only when a sample holds a
  // declaration. null is a stylesheet that cannot be read or parsed: no declaration can then be verified, so every one is refused.
  let sheetReads;
  const loadSheets = () => {
    if (sheetReads !== undefined) return sheetReads;
    const sheets = new Set();
    for (const el of palette.values()) {
      for (const rel of el.styles) if (rel.endsWith('.css') && !rel.endsWith('.inline.css')) sheets.add(rel);
    }
    const found = [];
    sheetReads = found;
    for (const rel of [...sheets].sort(cmp)) {
      try {
        const reads = attributeReads(fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8').replace(/^﻿/, ''));
        found.push({ rel, reads });
      } catch (e) {
        // A file that cannot be read (a system error code) and a stylesheet that does not parse are the same fact: unverifiable.
        if (!(e instanceof markup.ParseError) && typeof e.code !== 'string') throw e;
        sheetReads = null;
        break;
      }
    }
    return sheetReads;
  };
  // UI-WEB-261, UI-WEB-262: the names blocked for the element `id` -> the reads that block each ([{rel, via}]). A read of a stylesheet blocks
  // when it is global, and when it is local only if the resolved `styles` of the element hold the file (the element and every extender of it).
  const blockedOf = new Map();
  return (id) => {
    const sheets = loadSheets();
    if (sheets === null) return null;
    if (!blockedOf.has(id)) blockedOf.set(id, blockedNames(sheets, palette.get(id).styles));
    return blockedOf.get(id);
  };
}

function parseArgs(argv) {
  const o = { command: null, root: process.cwd(), only: [], elements: null, release: false, dryRun: false };
  const value = (i, name) => {
    if (i + 1 >= argv.length) throw new UsageError(`option ${name} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') o.root = path.resolve(value(i++, a));
    else if (a === '--only') {
      const v = value(i++, a);
      const [id, ...rest] = v.split(':');
      const state = rest.length === 0 ? null : rest.join(':');
      if (!ID_RE.test(id) || (state !== null && state === '')) throw new UsageError(`--only ${JSON.stringify(v)} is not <ID> or <ID>:<state>`);
      o.only.push({ id, state });
    } else if (a === '--elements') o.elements = value(i++, a);
    else if (a === '--release') o.release = true;
    else if (a === '--dry-run') o.dryRun = true;
    else if (a.startsWith('-')) throw new UsageError(`unknown option ${a}`);
    else if (o.command === null) o.command = a;
    else throw new UsageError(`unexpected argument ${JSON.stringify(a)}`);
  }
  if (o.command !== 'refresh' && o.command !== 'check' && o.command !== 'convert') throw new UsageError(`missing or unknown command ${JSON.stringify(o.command)} (the commands are: refresh, check, convert)`);
  // The options belong to one command each (UI-WEB-169, UI-WEB-192): a refusal, never a silent ignore.
  if (o.command === 'convert') {
    if (o.only.length > 0) throw new UsageError('--only is an option of refresh and check, not of convert (it takes every copy)');
    if (o.elements !== null) throw new UsageError('--elements is an option of check, not of convert');
    if (o.release) throw new UsageError('--release is an option of check, not of convert');
  } else if (o.dryRun) throw new UsageError('--dry-run is an option of convert, not of ' + o.command);
  if (o.command === 'refresh' && o.elements !== null) throw new UsageError('--elements is an option of check, not of refresh');
  if (o.command === 'refresh' && o.release) throw new UsageError('--release is an option of check, not of refresh');
  if (!fs.existsSync(o.root) || !fs.statSync(o.root).isDirectory()) throw new UsageError(`--root ${JSON.stringify(o.root)} is not a directory`);
  return o;
}

// ---------------------------------------------------------------------------
// Small readers
// ---------------------------------------------------------------------------

const tagIdOf = (raw) => markup.htmlTrim(raw).split('@')[0];
const tokens = markup.htmlTokens;
// An element tagged with a non-empty ID, as the class-ownership scanner reads `data-ds` (UI-WEB-74).
const hasDs = (el) => el.attrs.has('data-ds') && tagIdOf(el.attrs.get('data-ds')) !== '';
const spanOf = (el, name) => el.spans.find((s) => s.name === name);
// Whether a `data-ds-change` value holds at least one change (UI-MCK-6): the `|`-separated parts, each trimmed, an empty one dropped.
const hasChange = (raw) => raw.split('|').some((part) => markup.htmlTrim(part) !== '');

// `nameEnd` and `removal` (the edit that removes an attribute with the white space before it, UI-WEB-177) live in the markup scanner,
// shared with the composition of states.
const { nameEnd, removal } = markup;

// The instances of the region [lo, hi) of `els`: elements tagged `data-ds` that are not in `own` and have no instance as an
// ancestor inside the region (UI-WEB-152). What lies in an instance outside its fills belongs to its expansion, so the fills are
// searched by the caller. `/>` on a non-void element is read by a browser as an ignored slash, so the instance would be cut short
// at its start tag: refused as a ParseError, as is an instance no end tag closes.
function findInstances(file, lo, hi, own) {
  const { text, els } = file;
  // `under[i]` is true when element i has an instance of this region as an ancestor-or-self; parents come first, so one pass is enough.
  const under = new Uint8Array(els.length);
  const list = [];
  // The first element that starts at or after `lo` (the elements are in document order).
  let from = 0;
  for (let l = 0, h = els.length; l < h;) {
    const mid = (l + h) >> 1;
    if (els[mid].start < lo) l = mid + 1; else h = mid;
    from = l;
  }
  for (let i = from; i < els.length; i++) {
    const el = els[i];
    if (el.start >= hi) break;
    if (el.parent >= 0 && under[el.parent] === 1) { under[i] = 1; continue; }
    if (!hasDs(el) || own.has(el.index)) continue;
    const id = tagIdOf(el.attrs.get('data-ds'));
    if (el.selfClosing && !VOID.has(el.name)) throw new markup.ParseError(`the instance <${el.name}> tagged ${id} at line ${markup.lineOf(text, el.start)} is written self-closing`);
    if (!el.closed) throw new markup.ParseError(`the element <${el.name}> tagged ${id} at line ${markup.lineOf(text, el.start)} is never closed`);
    under[i] = 1;
    list.push(el);
  }
  return list;
}

// The place of every element of the one rooted at `els[first]`, as the child indices from the root: `r`, `r.0`, `r.0.2`. An element of
// an instance and the element of the sample of X that it expands from stand at the same path (UI-WEB-177, UI-WEB-253): a path counts
// element children only, so a fill, which replaces what lies in one element, moves no path outside it.
function elementPaths(els, first) {
  const end = els[first].end === null ? Infinity : els[first].end;
  const paths = new Map([[first, 'r']]);
  const kids = new Map();
  for (let i = first + 1; i < els.length && els[i].start < end; i++) {
    const p = els[i].parent;
    const n = kids.get(p) || 0;
    kids.set(p, n + 1);
    paths.set(i, `${paths.get(p)}.${n}`);
  }
  return paths;
}

// What an instance written in `text` says (UI-WEB-176): its element, state, extension flag, overrides, fills, owned attributes and
// classes. Only the elements whose nearest `data-ds` ancestor-or-self is the instance root carry its marks; a fill is opaque, so what
// lies inside a filled slot is not read for marks (its instances are judged on their own).
function readInstance(file, el) {
  const { text, els, owner } = file;
  // The names of `data-ds-state` in the order written (UI-WEB-218); `state` is their comma-joined token that every finding
  // prints (UI-WEB-226), `record` what the expansion writes back (set once the names are judged: UI-WEB-219).
  const names = tokens(el.attrs.get('data-ds-state'));
  const inst = {
    el,
    id: tagIdOf(el.attrs.get('data-ds')),
    names,
    state: names.join(','),
    record: names.join(' '),
    extension: el.attrs.has('data-ds-change') && hasChange(el.attrs.get('data-ds-change')),
    overrides: [],
    fills: [],
    // [{path, names, texts}]: the owned attributes listed on an element (UI-WEB-251); `texts` maps a name to the attribute as written
    // (name to end of value, UI-WEB-252) or to null when the element has no such attribute.
    owned: [],
    classes: tokens(el.attrs.get('data-ds-class')),
    rootClasses: tokens(el.attrs.get('class')),
  };
  const listing = [];
  const ownerIsRoot = (i) => owner[i] === el.index;
  // The place of an override in the instance: the text between the tags of its element, or the attribute as written there. A
  // null value is an entry whose place holds no text or no such attribute (EMBED-NO-TARGET).
  const valueOf = (e, entry) => {
    const at = entry.indexOf('@');
    if (at < 0) {
      if (!e.closed || e.void) return null;
      const content = text.slice(e.tagEnd, e.closeStart);
      return content.includes('<') ? null : content;
    }
    const s = spanOf(e, entry.slice(at + 1));
    return s === undefined ? null : text.slice(s.start, s.end);
  };
  let skipUntil = -1;
  for (let i = el.index; i < els.length && (i === el.index || els[i].start < el.end); i++) {
    const e = els[i];
    if (e.start < skipUntil) continue;
    if (i !== el.index && !ownerIsRoot(i)) continue;
    if (e.attrs.has('data-ds-text')) {
      for (const entry of tokens(e.attrs.get('data-ds-text'))) inst.overrides.push({ entry, value: valueOf(e, entry) });
    }
    if (e.attrs.has('data-ds-attr')) listing.push(i);
    if (e.attrs.has('data-ds-slot')) {
      inst.fills.push({ name: markup.htmlTrim(e.attrs.get('data-ds-slot')), lo: e.tagEnd, hi: e.closeStart, ok: e.closed && !e.void });
      skipUntil = e.closed ? e.end : Infinity;
    }
  }
  if (listing.length > 0) {
    const paths = elementPaths(els, el.index);
    for (const i of listing) {
      const names = tokens(els[i].attrs.get('data-ds-attr'));
      const texts = new Map();
      for (const n of names) {
        const s = spanOf(els[i], n);
        texts.set(n, s === undefined ? null : text.slice(s.start, s.end));
      }
      inst.owned.push({ path: paths.get(i), names, texts });
    }
  }
  return inst;
}

// The edits of the start tag of the root `R` of the sample text `T` that every expansion makes (UI-WEB-178): the marks of the sample
// dropped and the parent classes added to the `class` value. `point` is where the records of the instance go (after the last kept
// attribute) and `classTail` the ` class="..."` that goes there when the sample has no `class` (empty without parent classes). The
// conversion (UI-WEB-194) builds the start tag it compares with from the same edits, so the two cannot drift apart.
function rootEdits(T, R, parentClasses) {
  const edits = [];
  for (const s of R.spans) if (OWN_MARKS.includes(s.name)) edits.push(removal(T, R, s));
  const kept = R.spans.filter((s) => !OWN_MARKS.includes(s.name));
  const point = kept.length > 0 ? kept[kept.length - 1].end : nameEnd(T, R);
  let classTail = '';
  if (parentClasses !== '') {
    const cs = spanOf(R, 'class');
    if (cs === undefined) classTail = ` class="${parentClasses}"`;
    else if (cs.valueEnd === cs.valueStart) edits.push({ start: cs.end, end: cs.end, insert: `=" ${parentClasses}"` });
    else if (T[cs.valueStart] === '"' || T[cs.valueStart] === "'") edits.push({ start: cs.valueEnd - 1, end: cs.valueEnd - 1, insert: ` ${parentClasses}` });
    else edits.push({ start: cs.valueStart, end: cs.valueEnd, insert: `"${T.slice(cs.valueStart, cs.valueEnd)} ${parentClasses}"` });
  }
  return { edits, point, classTail };
}

// The marks of the sample of X, read from the markup of its root element `T` (UI-WEB-174, UI-WEB-175, UI-WEB-247): those on the elements
// whose nearest `data-ds` ancestor-or-self is the root. `readSheets` returns, for the element `id` of the sample, a Map from each
// lower-case name that a stylesheet blocks for that element (UI-WEB-261) to the reads that block it ([{rel, via}], UI-WEB-262), or null when
// the stylesheets cannot be read (UI-WEB-249); it is called only when a declaration needs it. Returns {error} when the
// sample breaks a rule of the marks, else {texts: entry -> {idx}, slots: name -> idx, slotOf: idx -> name, entriesOf: idx -> [entry],
// owned: idx -> [declared name], ownedByPath: path -> idx, markEls: [idx]}.
function readMarks(T, els, readSheets, id) {
  const owner = new Array(els.length);
  const children = new Array(els.length).fill(0);
  els.forEach((e, i) => {
    owner[i] = hasDs(e) ? i : (e.parent >= 0 ? owner[e.parent] : -1);
    if (e.parent >= 0) children[e.parent]++;
  });
  const marks = { texts: new Map(), slots: new Map(), slotOf: new Map(), entriesOf: new Map(), owned: new Map(), ownedByPath: new Map(), markEls: [] };
  for (let i = 0; i < els.length; i++) {
    if (owner[i] !== 0) continue;
    const e = els[i];
    let marked = false;
    if (e.attrs.has('data-ds-text')) {
      const list = tokens(e.attrs.get('data-ds-text'));
      for (const entry of list) {
        const at = entry.indexOf('@');
        const nm = at < 0 ? entry : entry.slice(0, at);
        if (!NAME_RE.test(nm) || (at >= 0 && !ATTRS.has(entry.slice(at + 1)))) return { error: `mark rule broken: entry ${JSON.stringify(entry)} is not <name> or <name>@<attr>` };
        if (marks.texts.has(entry)) return { error: `mark rule broken: entry ${JSON.stringify(entry)} occurs twice` };
        // An attribute is the place of one entry only: two entries on it would be two edits of one span (UI-WEB-174).
        if (at >= 0 && list.some((x) => x !== entry && x.endsWith(`@${entry.slice(at + 1)}`))) return { error: `mark rule broken: two entries name the attribute ${entry.slice(at + 1)} of one element` };
        if (at < 0) {
          // A text entry stands on an element that holds text only (UI-WEB-174).
          if (!e.closed || e.void || children[i] > 0 || T.slice(e.tagEnd, e.closeStart).includes('<') || e.attrs.has('data-ds-slot')) return { error: `mark rule broken: entry ${JSON.stringify(entry)} is not on an element that holds text only` };
        } else if (!e.attrs.has(entry.slice(at + 1))) {
          return { error: `mark rule broken: entry ${JSON.stringify(entry)} names an attribute the element lacks` };
        }
        marks.texts.set(entry, { idx: i });
      }
      marks.entriesOf.set(i, list);
      marked = true;
    }
    if (e.attrs.has('data-ds-slot')) {
      const name = markup.htmlTrim(e.attrs.get('data-ds-slot'));
      if (!NAME_RE.test(name) || marks.slots.has(name) || !e.closed || e.void) return { error: `mark rule broken: slot ${JSON.stringify(name)} is not a unique name on an element with an end tag` };
      marks.slots.set(name, i);
      marks.slotOf.set(i, name);
      marked = true;
    }
    if (e.attrs.has('data-ds-attr')) {
      const list = tokens(e.attrs.get('data-ds-attr'));
      for (const n of list) {
        if (!NAME_RE.test(n)) return { error: `mark rule broken: owned attribute ${JSON.stringify(n)} is not a lower-case attribute name` };
        if (list.indexOf(n) !== list.lastIndexOf(n)) return { error: `mark rule broken: owned attribute ${JSON.stringify(n)} occurs twice in one declaration` };
        if (deniedByName(n)) return { error: `owned attribute ${JSON.stringify(n)} is refused for ${id}: ${deniedKind(n)}` };
      }
      if (list.length > 0) {
        const read = readSheets(id);
        if (read === null) return { error: `owned attribute ${JSON.stringify(list[0])} cannot be verified for ${id}: a stylesheet of the palette cannot be read or parsed` };
        const bad = list.find((n) => read.has(n));
        if (bad !== undefined) return { error: `owned attribute ${JSON.stringify(bad)} is read for ${id} by ${read.get(bad).map((r) => `${r.rel}: ${r.via}`).join('; ')}` };
      }
      marks.owned.set(i, list);
      marked = true;
    }
    if (marked) marks.markEls.push(i);
  }
  if (marks.owned.size > 0) {
    const paths = elementPaths(els, 0);
    for (const i of marks.owned.keys()) marks.ownedByPath.set(paths.get(i), i);
  }
  return marks;
}

// ---------------------------------------------------------------------------
// Expansion
// ---------------------------------------------------------------------------

// The expansion of the instance `inst` (read from `text`) of the resolved sample `src` (UI-WEB-177, UI-WEB-178): {findings} with the
// findings of the instance itself ([{code, arg}]), or {text}. `fillTexts` (name -> markup) replaces the fills as written; null takes
// them as written. `ownedP` and `ownedX` are the classes the parent and the element own (UI-WEB-186).
function expand(src, inst, text, ownedP, ownedX, fillTexts) {
  const { T, els, marks } = src;
  const findings = [];
  const seen = new Set();
  const add = (code, arg) => { if (!seen.has(`${code} ${arg}`)) { seen.add(`${code} ${arg}`); findings.push({ code, arg }); } };

  // Fills: a slot the sample marks, filled once.
  const filled = new Map();
  for (const f of inst.fills) {
    const idx = marks.slots.get(f.name);
    if (idx === undefined || !f.ok || filled.has(f.name)) { add('EMBED-NO-SLOT', f.name); continue; }
    filled.set(f.name, { fill: f, idx });
  }
  // The content of a filled slot replaces its default content, so a place inside it is no place of the instance.
  const ranges = [...filled.values()].map(({ idx }) => ({ idx, lo: els[idx].tagEnd, hi: els[idx].closeStart }));
  const covered = (start, except) => ranges.some((r) => r.idx !== except && start >= r.lo && start < r.hi);
  for (const [name, { idx }] of filled) if (covered(els[idx].start, idx)) add('EMBED-NO-SLOT', name);

  // Overrides: an entry the sample marks, once, at a place that exists in the instance, and a value in the instance.
  const overridden = new Map();
  for (const ov of inst.overrides) {
    const target = marks.texts.get(ov.entry);
    if (target === undefined || ov.value === null || overridden.has(ov.entry) || covered(els[target.idx].start, -1)) { add('EMBED-NO-TARGET', ov.entry); continue; }
    overridden.set(ov.entry, ov.value);
  }

  // Owned attributes (UI-WEB-251, UI-WEB-253): a listed name stands on the element of the sample at the same path, which declares it,
  // and the element of the instance writes the attribute. Anything else is a name that nothing in the sample owns any more.
  const carried = new Map(); // sample element -> name -> the attribute as the instance writes it
  for (const o of inst.owned) {
    const idx = marks.ownedByPath.get(o.path);
    const decl = idx === undefined ? undefined : marks.owned.get(idx);
    const mine = new Map();
    for (const n of o.names) {
      const written = o.texts.get(n);
      if (decl === undefined || !decl.includes(n) || written === null || mine.has(n) || covered(els[idx].start, -1)) { add('EMBED-NO-TARGET', n); continue; }
      mine.set(n, written);
    }
    if (mine.size > 0) carried.set(idx, mine);
  }

  // Classes (UI-WEB-179, UI-WEB-187).
  for (const c of inst.classes) if (!(ownedP.has(c) && !ownedX.has(c))) add('EMBED-FOREIGN-CLASS', c);
  const accounted = new Set([...src.rootClasses, ...inst.classes]);
  for (const c of inst.rootClasses) if (!accounted.has(c)) add('EMBED-STRAY-CLASS', c);
  if (findings.length > 0) return { findings };

  const edits = [];
  let rootOwned = '';
  for (const m of marks.markEls) {
    const e = els[m];
    if (m !== 0 && covered(e.start, -1)) continue;
    const decl = marks.owned.get(m);
    if (decl !== undefined) {
      // The sample's value of a declared attribute is no default (UI-WEB-251): the instance's attribute stands at the place of the
      // sample's own one, a name it does not carry is gone, and a carried name the sample lacks follows the record (UI-WEB-252).
      const mine = carried.get(m) || new Map();
      for (const n of decl) {
        const s = spanOf(e, n);
        if (s === undefined) continue;
        edits.push(mine.has(n) ? { start: s.start, end: s.end, insert: mine.get(n) } : removal(T, e, s));
      }
      const names = decl.filter((n) => mine.has(n));
      const follow = names.filter((n) => spanOf(e, n) === undefined).map((n) => ` ${mine.get(n)}`).join('');
      const record = names.length > 0 ? `data-ds-attr="${names.join(' ')}"${follow}` : '';
      if (m === 0) rootOwned = record === '' ? '' : ` ${record}`;
      else {
        const markSpan = spanOf(e, 'data-ds-attr');
        edits.push(record === '' ? removal(T, e, markSpan) : { start: markSpan.start, end: markSpan.end, insert: record });
      }
    }
    const entries = marks.entriesOf.get(m) || [];
    if (m !== 0) {
      const textSpan = spanOf(e, 'data-ds-text');
      if (textSpan !== undefined) {
        const mine = entries.filter((x) => overridden.has(x));
        edits.push(mine.length > 0 ? { start: textSpan.start, end: textSpan.end, insert: `data-ds-text="${mine.join(' ')}"` } : removal(T, e, textSpan));
      }
      const slotSpan = spanOf(e, 'data-ds-slot');
      if (slotSpan !== undefined && !filled.has(marks.slotOf.get(m))) edits.push(removal(T, e, slotSpan));
    }
    for (const entry of entries) {
      if (!overridden.has(entry)) continue;
      const at = entry.indexOf('@');
      if (at < 0) edits.push({ start: e.tagEnd, end: e.closeStart, insert: overridden.get(entry) });
      else {
        const s = spanOf(e, entry.slice(at + 1));
        edits.push({ start: s.start, end: s.end, insert: overridden.get(entry) });
      }
    }
    const slotName = marks.slotOf.get(m);
    if (slotName !== undefined && filled.has(slotName)) {
      const f = filled.get(slotName).fill;
      edits.push({ start: e.tagEnd, end: e.closeStart, insert: fillTexts === null ? text.slice(f.lo, f.hi) : fillTexts.get(slotName) });
    }
  }

  // The start tag of the root (UI-WEB-178): the attributes of the sample in order, the marks of the sample dropped, the parent
  // classes on the class, then the records of the instance in a fixed order after the last kept attribute.
  const parentClasses = inst.classes.join(' ');
  const re = rootEdits(T, els[0], parentClasses);
  edits.push(...re.edits);
  let tail = re.classTail;
  tail += ` data-ds-state="${inst.record}"`;
  if (parentClasses !== '') tail += ` data-ds-class="${parentClasses}"`;
  const rootEntries = (marks.entriesOf.get(0) || []).filter((x) => overridden.has(x));
  if (rootEntries.length > 0) tail += ` data-ds-text="${rootEntries.join(' ')}"`;
  const rootSlot = marks.slotOf.get(0);
  if (rootSlot !== undefined && filled.has(rootSlot)) tail += ` data-ds-slot="${rootSlot}"`;
  tail += rootOwned;
  edits.push({ start: re.point, end: re.point, insert: tail });
  return { text: markup.applyEdits(T, edits) };
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

// Writes `text` to `abs` whole or not at all: a temporary file beside it, renamed over it.
function writeWhole(abs, text) {
  const tmp = `${abs}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, abs);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch (_) { /* the original is untouched either way */ }
    throw new core.FailError(`cannot write ${abs}: ${e.message}`);
  }
}

// Runs `refresh` or, when `o.command` is `check`, the check (the same computation: `check` builds each expansion and compares, writes
// nothing). Returns {code, lines}: the output (the sorted finding and extension lines, then the OK line when there is no finding).
// Throws UsageError and ConfigError (exit 2) before anything is written, and FailError (exit 1).
async function run(o) {
  const isCheck = o.command === 'check';
  loadConfig(o.root);
  const read = linkage.readPalette(o.root);
  if (read.malformed.length > 0) throw new core.FailError(linkage.malformedLines(read).join('\n'));
  const palette = read.elements;
  const entries = read.entries;

  for (const { id, state } of o.only) {
    const el = palette.get(id);
    if (!el) throw new UsageError(`--only ${id}: not an element of the palette`);
    if (state !== null && !el.states.some((s) => s.name === state)) throw new UsageError(`--only ${id}:${state}: ${id} declares no state ${state}`);
  }
  let listed = null;
  if (o.elements !== null) {
    listed = new Set(core.readElements(path.resolve(o.elements)));
    for (const id of listed) if (!palette.has(id)) throw new UsageError(`--elements: ${id} is not an element of the palette`);
  }

  // The sample files and the entities whose own state each shows. A pointer inside the baselines folder of an entity is a usage
  // error (UI-SCB-2): the command writes only samples.
  const shownBy = new Map();
  const ownStates = (e) => (e.own && Array.isArray(e.own.states) ? e.own.states : []);
  for (const e of entries) {
    for (const s of ownStates(e)) {
      if (typeof s.sample !== 'string') continue;
      if (!shownBy.has(s.sample)) shownBy.set(s.sample, []);
      shownBy.get(s.sample).push(e);
    }
  }
  for (const rel of shownBy.keys()) {
    for (const e of entries) {
      if (rel.startsWith(`${e.path}/design/baselines/`)) {
        throw new UsageError(`the sample pointer ${rel} lies inside the baselines folder ${e.path}/design/baselines of an entity; the command never writes a baseline`);
      }
    }
  }

  // Sample files, read and scanned once. A file that is missing, not valid UTF-8 or not scannable is {error}.
  const loaded = new Map();
  const parseFile = (rel, text) => {
    const els = markup.elements(text);
    // The owner of an element is its nearest `data-ds` ancestor-or-self (UI-WEB-74), computed once: parents come before children.
    const owner = new Int32Array(els.length);
    els.forEach((e, i) => { owner[i] = hasDs(e) ? i : (e.parent >= 0 ? owner[e.parent] : -1); });
    return { rel, text, els, owner };
  };
  const loadFile = (rel) => {
    if (loaded.has(rel)) return loaded.get(rel);
    let r;
    try {
      const bytes = fs.readFileSync(path.join(o.root, ...rel.split('/')));
      // Strictly decoded with the BOM kept: a file that is not valid UTF-8 would not come back byte for byte.
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      r = parseFile(rel, text);
    } catch (e) {
      if (e.code === 'ENOENT' || e.code === 'EISDIR' || e instanceof TypeError || e instanceof markup.ParseError) r = { rel, error: true, missing: e.code === 'ENOENT' || e.code === 'EISDIR' };
      else throw e;
    }
    loaded.set(rel, r);
    return r;
  };

  const readSheets = sheetReader(o.root, palette);
  const readMarksOf = (T, els, id) => readMarks(T, els, readSheets, id);

  // UI-WEB-186: the classes an entity owns, for the parent-class rule.
  const scans = new Map();
  const scanOf = (rel) => {
    if (!scans.has(rel)) {
      const f = loadFile(rel);
      let s = null;
      if (!f.error) {
        try { s = scanSample(f.text); } catch (e) { if (!(e instanceof markup.ParseError)) throw e; }
      }
      scans.set(rel, s);
    }
    return scans.get(rel);
  };
  const ownedEl = new Map();
  const ownedOfElement = (id) => {
    if (ownedEl.has(id)) return ownedEl.get(id);
    const set = new Set();
    const visited = new Set();
    // UI-WEB-74 and UI-WEB-101: the classes of its own samples on its own nodes, and those of every element of its base chain.
    for (let cur = id; cur && !visited.has(cur) && palette.has(cur);) {
      visited.add(cur);
      const el = palette.get(cur);
      for (const s of el.ownStates) {
        const scan = scanOf(s.sample);
        if (scan !== null) for (const c of scan.owned.get(cur) || []) set.add(c);
      }
      cur = el.extends ? el.extends.base : null;
    }
    ownedEl.set(id, set);
    return set;
  };
  const ownedEnt = new Map();
  const ownedOfEntry = (e) => {
    if (ownedEnt.has(e)) return ownedEnt.get(e);
    const set = new Set();
    for (const s of ownStates(e)) {
      if (typeof s.sample !== 'string') continue;
      const f = loadFile(s.sample);
      if (f.error) continue;
      const inInstance = new Array(f.els.length);
      f.els.forEach((el, i) => {
        inInstance[i] = hasDs(el) || (el.parent >= 0 && inInstance[el.parent]);
        if (!inInstance[i]) for (const c of tokens(el.attrs.get('class'))) set.add(c);
      });
    }
    ownedEnt.set(e, set);
    return set;
  };
  // A parent is {ids: [element IDs], ents: [entries of screens and layouts]}.
  const ownedOfParent = (parent) => {
    const set = new Set();
    for (const id of parent.ids) for (const c of ownedOfElement(id)) set.add(c);
    for (const e of parent.ents) for (const c of ownedOfEntry(e)) set.add(c);
    return set;
  };

  // --elements (UI-WEB-163): the listed elements and every element whose sample holds an instance of one, directly or through the
  // samples of others.
  let judged = null;
  if (listed !== null) {
    const embeds = new Map();
    for (const [id, el] of palette) {
      const set = new Set();
      for (const s of el.ownStates) {
        const f = loadFile(s.sample);
        if (f.error) continue;
        const own = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
        for (const e of f.els) if (hasDs(e) && e !== own && tagIdOf(e.attrs.get('data-ds')) !== id) set.add(tagIdOf(e.attrs.get('data-ds')));
      }
      embeds.set(id, set);
    }
    judged = new Set(listed);
    for (let changed = true; changed;) {
      changed = false;
      for (const [id, set] of embeds) {
        if (!judged.has(id) && [...set].some((x) => judged.has(x))) { judged.add(id); changed = true; }
      }
    }
  }
  const selectedBy = (only) => (id, names) => (only.length === 0 || only.some((x) => x.id === id && (x.state === null || names.includes(x.state)))) && (judged === null || judged.has(id));

  // The sample of an element for a state, resolved (UI-WEB-177): the markup of its root with the nested instances expanded, and its
  // marks. {fail: 'cycle'} or {fail: 'source', sample} when it has no expansion. The stack holds the elements being expanded: an
  // instance of one of them is a cycle (UI-WEB-180).
  // The result does not depend on the path above it unless a cycle is met, so it is kept per (element, state): {reach: the elements
  // its expansion touches, height: the depth of the samples below it}. A cached result is reused when no element of its reach is on the
  // stack; a cycle that closes inside the sample itself is kept as well. `cut` is the stack position a cycle closes at.
  const sources = new Map();
  const resolveSample = (id, state, stack) => {
    const at = stack.indexOf(id);
    if (at >= 0) return { fail: 'cycle', cut: at };
    const key = `${id}\0${state}`;
    let r = sources.get(key);
    if (r === undefined) {
      r = buildSource(id, state, [...stack, id]);
      // A cycle through an element above this sample depends on the path: not kept.
      if (r.fail !== 'cycle' || r.cut >= stack.length) sources.set(key, r);
    }
    if (r.fail === undefined) {
      for (let i = 0; i < stack.length; i++) if (r.reach.has(stack[i])) return { fail: 'cycle', cut: i };
    }
    return r;
  };
  const buildSource = (id, state, stack) => {
    // The names of an instance are checked against the states first, but the `base` of an element comes from its passport as written: with an
    // `extends` that names no element it may name a state the element lacks, so the state may be undeclared (UI-WEB-264).
    const declared = palette.get(id).states.find((s) => s.name === state);
    const rel = declared === undefined ? undefined : declared.sample;
    const sample = rel === undefined ? '-' : rel;
    const bad = (reason) => ({ fail: 'source', sample, reason: oneLine(reason) });
    if (rel === undefined) return bad(`sample missing: ${id} declares no sample for the state ${state}`);
    const f = loadFile(rel);
    // `fileError` marks a file that cannot be read at all: `convert` keeps this text for it (UI-WEB-264) and says a file it could not parse
    // (UI-WEB-266) only of a file that reads but that it cannot work on.
    if (f.error) return { ...bad(f.missing ? `sample missing: ${rel} does not exist` : `sample unparsable: the file ${rel} is not valid UTF-8 markup`), fileError: true };
    const R = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
    if (R === undefined) return bad(`sample unparsable: no element of the file carries data-ds ${id}`);
    if (!R.closed) return bad(`sample unparsable: the root element of ${id} has no end tag`);
    try {
      const inside = f.els.filter((e) => e.start > R.start && e.start < R.end);
      const instances = findInstances(f, R.tagEnd, R.closeStart, NO_ELEMENTS);
      // Where a sample has marks or instances, an element no end tag closes makes the nesting uncertain, as it does for a file
      // being rewritten: the sample cannot be a source.
      const marked = [R, ...inside].some((e) => e.attrs.has('data-ds-text') || e.attrs.has('data-ds-slot') || e.attrs.has('data-ds-attr'));
      if ((instances.length > 0 || marked) && inside.some((e) => !e.closed)) return bad('sample unparsable: an element inside the root has no end tag, so the nesting is uncertain');
      const ctx = newContext(f, 'refresh', stack, null);
      ctx.deps = [];
      const parent = { ids: [id], ents: [] };
      const edits = [];
      let failed = false;
      for (const el of instances) {
        const r = processInstance(ctx, el, parent, 1);
        edits.push(...r.edits);
        failed = failed || r.failed;
      }
      if (failed) {
        const cuts = ctx.deps.filter((d) => d.fail === 'cycle').map((d) => d.cut);
        if (cuts.length > 0) return { fail: 'cycle', cut: Math.min(...cuts) };
        // UI-WEB-188: the reason is that of the nested sample, or of the nested finding when it is no source finding.
        if (ctx.deps.some((d) => d.fail === 'large')) return { fail: 'large' };
        return bad(ctx.sourceReason !== undefined ? ctx.sourceReason : `an instance in the sample is ${(ctx.lines[0] || 'a finding').split(' ')[0]}`);
      }
      // The size of the root with its instances expanded, known before anything is built: the sum stops the growth at the limit.
      let size = R.end - R.start;
      for (const e of edits) size += e.insert.length - (e.end - e.start);
      if (size > MAX_SIZE) return { fail: 'large' };
      const reach = new Set([id]);
      let height = 1;
      for (const d of ctx.deps) {
        for (const x of d.reach) reach.add(x);
        height = Math.max(height, d.height + 1);
      }
      const T = markup.applyEdits(f.text.slice(R.start, R.end), edits.map((e) => ({ start: e.start - R.start, end: e.end - R.start, insert: e.insert })));
      const els = markup.elements(T);
      const marks = readMarksOf(T, els, id);
      if (marks.error !== undefined) return bad(marks.error);
      // Defensive: the root is closed in the file and the edits lie inside instances, so the root of the expansion is closed as well.
      if (els.length === 0 || !els[0].closed) return bad('sample unparsable: the root of the expanded sample has no end tag');
      return { T, els, marks, rootClasses: tokens(els[0].attrs.get('class')), reach, height, sample: rel };
    } catch (e) {
      if (e instanceof markup.ParseError) return bad(`sample unparsable: the expansion of the sample cannot be parsed: ${e.message}`);
      throw e;
    }
  };

  function newContext(file, mode, stack, select) {
    const ctx = { file, mode, stack, select, lines: [], failed: false, counts: { refreshed: 0, unchanged: 0, compared: 0, unmarked: 0 } };
    ctx.finding = (line) => { ctx.failed = true; ctx.lines.push(line); };
    return ctx;
  }

  // Judges, and in `refresh` rewrites, the instance `el` of the file of `ctx` and the instances in its fills. Returns {edits: the
  // edits of the file (offsets of the original text, no two overlapping), failed}.
  function processInstance(ctx, el, parent, depth) {
    const { text, els, rel } = ctx.file;
    const inst = readInstance(ctx.file, el);
    const at = `${rel}:${markup.lineOf(text, el.start)}`;
    const tail = `${at} ${inst.id} ${inst.state}`;
    const selected = ctx.select === null || ctx.select(inst.id, inst.names);
    const nestedParent = { ids: palette.has(inst.id) ? [inst.id] : [], ents: [] };
    // The recursion over fills stops here (UI-WEB-180): nothing below an instance that deep is read, and it is untouched.
    if (depth > MAX_DEPTH) {
      if (selected && !inst.extension) ctx.finding(`EMBED-TOO-DEEP ${tail}`);
      return { edits: [], failed: true };
    }
    // The instances in the fills of an instance, each judged on its own, with the parent the instance is.
    const nested = () => {
      const per = new Map();
      let failed = false;
      for (const f of inst.fills) {
        if (!f.ok) continue;
        const edits = [];
        for (const n of findInstances(ctx.file, f.lo, f.hi, NO_ELEMENTS)) {
          const r = processInstance(ctx, n, nestedParent, depth + 1);
          edits.push(...r.edits);
          failed = failed || r.failed;
        }
        if (!per.has(f.name)) per.set(f.name, { f, edits });
      }
      return { per, failed, all: [...per.values()].flatMap((x) => x.edits) };
    };
    if (inst.extension) {
      if (selected) { ctx.lines.push(`EMBED-EXTENSION ${at} ${inst.id}`); ctx.counts.unchanged++; }
      return { edits: [], failed: false };
    }
    if (!selected) {
      // Neither rewritten nor reported, but an instance in its fills is selected on its own.
      const n = nested();
      return { edits: n.all, failed: false };
    }
    const fail = (line) => { ctx.finding(line); return { edits: [], failed: true }; };
    // UI-WEB-263: an EMBED-SOURCE-UNPARSABLE finding; the first reason of a file is kept for the sample that embeds it (UI-WEB-188).
    const unparsable = (sample, reason) => {
      const why = oneLine(reason);
      if (ctx.sourceReason === undefined) ctx.sourceReason = why;
      return fail(`EMBED-SOURCE-UNPARSABLE ${tail} ${sample} ${why}`);
    };
    if (inst.names.length === 0) {
      // The check judges an instance that names a state only (UI-WEB-171).
      if (ctx.mode === 'check') { ctx.counts.unmarked++; return { edits: [], failed: false }; }
      return fail(`EMBED-NO-STATE ${at} ${inst.id}`);
    }
    const element = palette.get(inst.id);
    if (element === undefined) return fail(`EMBED-UNKNOWN-ELEMENT ${tail}`);
    // The names (UI-WEB-218): each declared by the element and written once; a finding names the first undeclared or repeated one.
    const declaredStates = new Set(element.states.map((s) => s.name));
    const undeclared = inst.names.find((n) => !declaredStates.has(n));
    if (undeclared !== undefined) return fail(`EMBED-UNKNOWN-STATE ${at} ${inst.id} ${undeclared}`);
    const repeated = inst.names.find((n, i) => inst.names.indexOf(n) !== i);
    if (repeated !== undefined) return fail(`EMBED-DUPLICATE-STATE ${at} ${inst.id} ${repeated}`);
    // The expansion writes the names in the order of the palette (UI-WEB-219), whatever the order written.
    const ordered = element.states.map((s) => s.name).filter((n) => inst.names.includes(n));
    inst.record = ordered.join(' ');
    // The base state contributes no change, so what is composed is the base sample and the samples of the other names (UI-WEB-220).
    const base = element.base;
    if (ordered.length >= 2 && base === null) return fail(`EMBED-NO-BASE ${tail}`);
    const named = ordered.length === 1 ? ordered : ordered.filter((n) => n !== base);
    const baseSrc = named.length === 1 ? null : resolveSample(inst.id, base, ctx.stack);
    const srcs = (baseSrc === null ? [] : [baseSrc]).concat(named.map((n) => resolveSample(inst.id, n, ctx.stack)));
    if (ctx.deps) ctx.deps.push(...srcs);
    const bad = srcs.find((s) => s.fail !== undefined);
    if (bad !== undefined) {
      if (bad.fail === 'large') return fail(`EMBED-TOO-LARGE ${tail}`);
      if (bad.fail === 'cycle') return fail(`EMBED-CYCLE ${tail}`);
      return unparsable(bad.sample, bad.reason);
    }
    if (Math.max(...srcs.map((s) => s.height)) + depth - 1 > MAX_DEPTH) return fail(`EMBED-TOO-DEEP ${tail}`);
    let src = srcs[srcs.length - 1];
    if (baseSrc !== null) {
      // Several samples: the composition of UI-WEB-221, in which a conflict at a place the instance overrides or fills is cleared.
      const composed = composeSamples(baseSrc, named.map((name, i) => ({ name, src: srcs[i + 1] })), {
        entries: inst.overrides.filter((x) => x.value !== null).map((x) => x.entry),
        slots: inst.fills.filter((f) => f.ok).map((f) => f.name),
      });
      if (composed.large) return fail(`EMBED-TOO-LARGE ${tail}`);
      if (composed.unusable !== undefined) return unparsable(composed.unusable.sample, `sample unusable for the combination: ${composed.why}`);
      if (composed.conflicts !== undefined) {
        for (const c of composed.conflicts) ctx.finding(`EMBED-STATE-CONFLICT ${tail} ${c.place} ${c.s1} ${c.s2}`);
        return { edits: [], failed: true };
      }
      let els;
      try { els = markup.elements(composed.text); } catch (e) { if (!(e instanceof markup.ParseError)) throw e; els = []; }
      const marks = els.length === 0 ? { error: 'sample unparsable: the composed text cannot be parsed' } : readMarksOf(composed.text, els, inst.id);
      // The composition broke a rule of the marks (UI-WEB-174): no sample to expand.
      if (marks.error !== undefined) return unparsable(baseSrc.sample, marks.error.replace('mark rule broken: ', 'mark rule broken in the composed text: '));
      // Defensive, as for a sample: every sample that is composed has a closed root.
      if (!els[0].closed) return unparsable(baseSrc.sample, 'sample unparsable: the root of the composed text has no end tag');
      src = { T: composed.text, els, marks, rootClasses: tokens(els[0].attrs.get('class')) };
    }
    const own = expand(src, inst, text, ownedOfParent(parent), ownedOfElement(inst.id), null);
    if (own.findings !== undefined) {
      for (const f of own.findings) ctx.finding(`${f.code} ${tail} ${f.arg}`);
      return { edits: [], failed: true };
    }
    if (own.text.length > MAX_SIZE) return fail(`EMBED-TOO-LARGE ${tail}`);
    const n = nested();
    const current = text.slice(el.start, el.end);
    const dirty = own.text !== current;
    if (ctx.mode === 'check') {
      ctx.counts.compared++;
      if (!dirty) return { edits: [], failed: false };
      // UI-WEB-164: an instance tagged with an older plain-integer version is catch-up debt, tolerated unless `--release`.
      const tag = markup.htmlTrim(el.attrs.get('data-ds'));
      const declared = tag.slice(tag.indexOf('@') + 1);
      const version = element.version;
      if (!o.release && tag.includes('@') && CANONICAL_VERSION_RE.test(declared) && Number.isSafeInteger(Number(declared)) && Number.isSafeInteger(version) && Number(declared) < version) {
        ctx.lines.push(`DEBT-EMBED-DRIFT ${at} ${inst.id}@${declared} ${inst.state}, current version is ${version}`);
      } else {
        ctx.finding(`EMBED-DRIFT ${tail}`);
      }
      return { edits: [], failed: false };
    }
    if (!dirty) { ctx.counts.unchanged++; return { edits: n.all, failed: n.failed }; }
    ctx.counts.refreshed++;
    // The fills are the ones the instances in them were refreshed into.
    const fillTexts = new Map();
    for (const [name, { f, edits }] of n.per) {
      fillTexts.set(name, markup.applyEdits(text.slice(f.lo, f.hi), edits.map((e) => ({ start: e.start - f.lo, end: e.end - f.lo, insert: e.insert }))));
    }
    const final = expand(src, inst, text, ownedOfParent(parent), ownedOfElement(inst.id), fillTexts);
    // The fills grew by the instances refreshed in them: the bound holds for what would be written.
    if (final.text.length > MAX_SIZE) { ctx.counts.refreshed--; return fail(`EMBED-TOO-LARGE ${tail}`); }
    return { edits: [{ start: el.start, end: el.end, insert: final.text }], failed: n.failed };
  }

  // The conversion of copies without marks (UI-WEB-192 to UI-WEB-211) works on the same files, samples and ownership as the commands
  // above; it only needs to replace the text of a file it has marked and to forget the samples resolved from the old text.
  if (o.command === 'convert') {
    const files = [...shownBy.keys()].sort(cmp);
    const result = convertModule.convert({
      dryRun: o.dryRun, palette, files, shownBy,
      loadFile,
      setText: (rel, text) => { loaded.set(rel, parseFile(rel, text)); },
      resetSources: () => sources.clear(),
      resolveSample, ownedOfParent, ownedOfElement,
      helpers: { hasDs, tagIdOf, tokens, spanOf, removal, nameEnd, rootEdits, readMarks: readMarksOf, hasChange, markup, VOID, cmp, ATTRS, OWN_MARKS, MAX_DEPTH, MAX_SIZE },
    });
    for (const w of result.writes) writeWhole(path.join(o.root, ...w.rel.split('/')), w.text);
    return { code: result.code, lines: result.lines };
  }

  // Every sample read and judged. An unparsable one is a finding and stays as it is.
  const select = selectedBy(o.only);
  const lines = [];
  let failing = false;
  const counts = { refreshed: 0, unchanged: 0, compared: 0, unmarked: 0 };
  const results = [];
  for (const rel of [...shownBy.keys()].sort(cmp)) {
    const abs = path.join(o.root, ...rel.split('/'));
    let bytes;
    try {
      bytes = fs.readFileSync(abs);
    } catch (e) {
      // A path that is no file any more (a directory put in its place after the palette was read) is a file that is not there.
      if (e.code !== 'ENOENT' && e.code !== 'EISDIR') throw e;
      // A file that is not there holds no marked instance: the check skips it silently (UI-WEB-172), refresh reports it.
      if (!isCheck) { failing = true; lines.push(`EMBED-UNPARSABLE ${rel}`); }
      continue;
    }
    // UI-WEB-172: the check judges a file whose bytes contain `data-ds-state` and no other, whatever its markup or encoding. The test
    // is on the raw bytes (latin1 keeps ASCII and never throws).
    if (isCheck && !bytes.toString('latin1').includes('data-ds-state')) continue;
    const f = loadFile(rel);
    const shown = shownBy.get(rel);
    const stack = shown.filter((e) => palette.has(e.id)).map((e) => e.id);
    const parent = { ids: stack, ents: shown.filter((e) => !palette.has(e.id)) };
    let ctx;
    let edits = [];
    try {
      if (f.error) throw new markup.ParseError('the file cannot be read');
      // The own element of a sample is the first element tagged with the ID of the entity it shows (UI-WEB-152).
      const own = new Set();
      for (const id of stack) {
        const first = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
        if (first !== undefined) own.add(first.index);
      }
      const outer = findInstances(f, 0, Infinity, own);
      // The scanner models explicit end tags only: where a sample has an instance to cut out and any element no end tag closes, the
      // nesting is not certain and the file is refused whole rather than written on a guess.
      const open = f.els.find((e) => !e.closed);
      if (outer.length > 0 && open !== undefined) {
        throw new markup.ParseError(`the element <${open.name}> at line ${markup.lineOf(f.text, open.start)} has no end tag (an implied end tag is not read)`);
      }
      ctx = newContext(f, o.command, stack, select);
      for (const el of outer) edits.push(...processInstance(ctx, el, parent, 1).edits);
    } catch (e) {
      // A RangeError is a stack that ran out or two edits that overlap: the file is refused whole, never a crash.
      if (e instanceof markup.ParseError || e instanceof RangeError) { failing = true; lines.push(`EMBED-UNPARSABLE ${rel}`); continue; }
      throw e;
    }
    lines.push(...ctx.lines);
    failing = failing || ctx.failed;
    for (const k of Object.keys(counts)) counts[k] += ctx.counts[k];
    if (!isCheck && edits.length > 0) results.push({ abs, text: markup.applyEdits(f.text, edits) });
  }

  // Nothing is written before every instance is judged.
  for (const r of results) writeWhole(r.abs, r.text);

  const out = [...lines].sort(cmp);
  if (failing) return { code: 1, lines: out };
  if (isCheck) out.push(`${NAME}: OK (${counts.compared} checked, ${counts.unmarked} unmarked)`);
  else out.push(`${NAME}: OK (${counts.refreshed} refreshed, ${counts.unchanged} unchanged)`);
  return { code: 0, lines: out };
}

async function main() {
  try {
    const o = parseArgs(process.argv.slice(2));
    const r = await run(o);
    process.stdout.write(`${r.lines.join('\n')}\n`);
    process.exitCode = r.code;
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) {
      process.stderr.write(`${NAME}: ${e.message}\n`);
      process.exitCode = 2;
    } else if (e instanceof core.FailError) {
      process.stderr.write(e.message.split('\n').map((l) => `${NAME}: ${l}\n`).join(''));
      process.exitCode = 1;
    } else {
      throw e;
    }
  }
}

if (require.main === module) main();

module.exports = { refresh: run, check: run, run, parseArgs, CONFIG_REL, readMarks, blockedNames, oneLine, sheetReader, hasDs, tagIdOf };
