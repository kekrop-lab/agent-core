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
//   node ui-web-embed.cjs convert [--dry-run] [--root <dir>] [<path>...]   (once per project: turns copies without marks into instances,
//                                  UI-WEB-192 to UI-WEB-211; the work is in ui-web-embed-convert.cjs; the paths limit it to the
//                                  sample files under them, UI-WEB-320 to UI-WEB-326)
//
// In short:
//   - the samples are the files the `sample` pointers of every element, screen and layout name; an instance names its state with
//     `data-ds-state` (UI-WEB-152); a non-empty `data-ds-change` makes it an extension that is never rewritten, though the marked instances in it are judged (UI-WEB-159);
//   - the expansion of an instance is the root element of the sample of its element for its state, byte for byte, with nested
//     instances expanded, the overridden texts (`data-ds-text`) and filled slots (`data-ds-slot`) applied and the parent classes
//     (`data-ds-class`) added to the root (UI-WEB-173 to UI-WEB-180); no condition, loop or expression exists (UI-WEB-185);
//   - `refresh` replaces an instance whole by its expansion; `check` is the same computation that writes nothing: an instance
//     that differs from its expansion in any byte is `EMBED-DRIFT` (a version tag below the current plain integer is the
//     non-failing `DEBT-EMBED-DRIFT` unless `--release`, UI-WEB-164);
//   - `check` judges no instance of a sample file whose bytes contain no `data-ds-state` (UI-WEB-172), but counts its unmarked copies in the
//     OK line and says how many of them stand in such files (UI-WEB-580);
//   - an attribute that the sample declares owned (`data-ds-attr`, UI-WEB-247) is the instance's entirely: the expansion keeps the
//     instance's own value or absence and takes nothing of it from the sample (UI-WEB-251, 252, 257); a declaration of a name that a
//     stylesheet reads for the element (a read local to the @scope block of another element does not count, UI-WEB-261), or of class,
//     style, hidden, a data-ds attribute or a text-valued attribute, breaks the rules of the marks (UI-WEB-248 to 250, 261, 262,
//     ui-web-embed-attrs.cjs reads the stylesheets);
//   - the owned attributes that a nested root outside every slot fill records in `data-ds-attr` (and the nodes inside it that its own element
//     declares owned) are owned places of X as well: an instance of X writes its own value or none there and lists the names in the record of
//     that node, `refresh` keeps it, `check` finds no drift, `convert` matches a copy that differs only there, the neutral form empties the
//     value, and inside an open fill nothing passes through (UI-WEB-453 to UI-WEB-457, UI-WEB-337);
//   - `data-ds-closed-slot="<name>"` on the slot element of a nested instance in the sample of X says that X fills that slot itself: the
//     slot as a whole is no mark of X, its fill is X's own markup (kept by `refresh`, compared by `check`, judged by `EMBED-STATE-INDISTINCT`),
//     and the expansion writes the attribute back after the record. The marks of the nested instances inside the fill stay marks of X, told
//     by their node in the fill and never by their name: `refresh` puts an instance's values back at them, paired by node, and a value that
//     pairs with no node falls back to the sample's default (UI-WEB-430 to UI-WEB-436). A value that is not the slot name of its node, or the
//     attribute outside such a place, is `EMBED-CLOSED-SLOT <file>:<line> <name> <reason>`; no command writes the attribute (UI-WEB-397 to UI-WEB-404);
//   - `data-ds-open-slot="<name>"` on the slot element of a nested instance inside a closed fill of X opens that slot: it is a mark of X though its content
//     holds elements (UI-WEB-437 would close it implicitly); an instance fills it with any content, `refresh` keeps it, `convert` lets a copy hold any content
//     there, the neutral form empties it, and the marks inside the content are the instance's own. A value that is not the slot name of its node, an element
//     that also carries `data-ds-closed-slot`, or the attribute outside such a place, is `EMBED-OPEN-SLOT <file>:<line> <name> <reason>`; no command writes
//     the attribute (UI-WEB-537 to UI-WEB-548);
//   - `data-ds-slot="<name>"` on the root of an instance nested at the top of the sample of X, where the nested element marks no slot of that name, is a
//     node slot: the whole nested node is the default content of the slot, and an instance of X fills it with one element of its own that carries the
//     name at the place of the nested node (an instance, a copy or plain markup, opaque to X as any fill). The expansion writes the fill in place of the
//     node, or the default node without the record; `convert` matches any single element at the place and writes the record on it, and never marks a
//     node slot; the neutral form drops the node. A name that another slot of the element holds, or a root that also carries `data-ds-closed-slot`, is
//     `EMBED-NODE-SLOT <file>:<line> <name> <reason>` and makes the sample no source (UI-WEB-485 to UI-WEB-492);
//   - a root tag that the element lists in `ownedTags` is the instance's entirely, as is the root tag of a nested instance whose element lists
//     tags: the expansion writes the tag the instance has, with no record, and a tag outside the list is `EMBED-TAG-REFUSED` (UI-WEB-407 to
//     UI-WEB-417);
//   - a failure is a finding that names the instance and leaves it untouched with everything inside it (UI-WEB-181, 182, 187).
//
// Exit: 0 no finding; 1 a finding; 2 a usage error or a bad config (UI-WEB-154); 3 an unexpected exception, named with the sample it was working on
// (UI-WEB-613). `--root` is the root of the project.

'use strict';

const fs = require('fs');
const path = require('path');
const { CONFIG_REL, ConfigError, loadConfig } = require('./ui-web-config.cjs');
const linkage = require('../../ui/tooling/ui-linkage.cjs');
const uiRoot = require('../../ui/tooling/ui-root.cjs');
const core = require('../../ui/tooling/ui-screenshots-core.cjs');
const markup = require('./ui-web-markup.cjs');
const { VOID, scanSample } = require('./ui-web-class-ownership.cjs');
const { attributeReads } = require('./ui-web-embed-attrs.cjs');
const convertModule = require('./ui-web-embed-convert.cjs');
const { compose: composeSamples, pairedElements } = require('./ui-web-embed-compose.cjs');
const { hintsOf } = require('./ui-web-embed-hints.cjs');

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
// UI-WEB-397: the attribute that names a slot of a nested instance that the sample of X fills itself.
const CLOSED = 'data-ds-closed-slot';
// UI-WEB-537: the attribute that opens the slot of a nested instance inside a closed fill, so that its content (elements included) is the instance's own.
const OPEN = 'data-ds-open-slot';
// The name that `e` lists as closed (UI-WEB-397): the value, when it equals the `data-ds-slot` name of the same element, else null. A value
// that is not that name is refused where the samples are judged (UI-WEB-401), so no mark ever reads it as a closed slot.
const closedName = (e) => {
  if (!e.attrs.has(CLOSED) || !e.attrs.has('data-ds-slot')) return null;
  const v = markup.htmlTrim(e.attrs.get(CLOSED));
  return v !== '' && v === markup.htmlTrim(e.attrs.get('data-ds-slot')) ? v : null;
};
// UI-WEB-537: the name that `e` opens, the value when it equals the `data-ds-slot` name of the same element, else null (a value that is not that name is
// refused where the samples are judged, UI-WEB-543, so no mark ever reads it as an opened slot).
const openName = (e) => {
  if (!e.attrs.has(OPEN) || !e.attrs.has('data-ds-slot')) return null;
  const v = markup.htmlTrim(e.attrs.get(OPEN));
  return v !== '' && v === markup.htmlTrim(e.attrs.get('data-ds-slot')) ? v : null;
};
// UI-WEB-401: why the attribute on `e` is refused, or null. `passed` tells whether the element stands at a place that UI-WEB-330 lets a mark
// pass through; the reason of the place wins over the reason of the value when both hold.
const closedReason = (e, passed) => {
  if (!passed) return 'outside a passed-through place';
  return closedName(e) === null ? 'no slot record of that name on the node' : null;
};
// Whether the element `i` of `els` may carry the attribute (UI-WEB-427) in a sample whose own element is `top` (-1 when the file has none).
// Its nearest `data-ds` ancestor-or-self `o` is a nested root, and it is no content of a slot of `o` when `o` is an instance (that content
// is a fill and belongs to the instance, UI-WEB-190). Climbing from `o` through the instances whose expansion holds it: where the climb reaches
// the own element of the sample, the author of that sample states it (UI-WEB-397) and the place is passed through. Where it stops at an
// instance that stands in a fill, or at a file with no own element, the attribute is valid only at the node where that instance's own sample
// writes it (`judge(r, i)`: the expansion of the instance at `r` writes it at the node `i`); without `judge` such a place is not judged.
function passedPlace(els, owner, i, top, judge, needClosed = false) {
  const o = owner[i];
  if (o < 0 || o === top) return false;
  const isInstance = (x) => tokens(els[x].attrs.get('data-ds-state') || '').length > 0;
  // `x` stands in the content of a slot element of `p`, `p` being its nearest `data-ds` ancestor.
  const inFillOf = (x, p) => {
    for (let a = els[x].parent; a >= p; a = els[a].parent) if (els[a].attrs.has('data-ds-slot')) return true;
    return false;
  };
  if (isInstance(o) && inFillOf(i, o)) return false;
  // Some slot element of `p` between `x` and `p` is open: `x` stands in a fill that is not closed. A closed fill holds X's own markup and the marks of X
  // (UI-WEB-430), so the climb goes on through it (UI-WEB-435); an open fill is where the climb stops. A slot is closed when it carries the attribute or
  // stands in a closed fill, since it then holds an element (the slot below it, at least) and is closed implicitly (UI-WEB-437): the slots that hold `x` are
  // read from the outermost down, and one that no closed slot above it or itself closes is open.
  const inOpenFillOf = (x, p) => {
    const chain = [];
    for (let a = els[x].parent; a >= 0; a = els[a].parent) if (els[a].attrs.has('data-ds-slot')) chain.push(a);
    let closed = false;
    for (let k = chain.length - 1; k >= 0; k--) {
      // UI-WEB-538: a slot that opens (`data-ds-open-slot`) inside a closed fill holds a fill that is open again, the instance's own.
      closed = closedName(els[chain[k]]) !== null || (closed && openName(els[chain[k]]) === null);
      if (chain[k] >= p && !closed) return true;
    }
    return false;
  };
  // `inst` is the highest instance met so far, `viaSlot` tells that the climb has left a slot element of a nested root that is no instance (an
  // unmarked copy inside an expansion): that slot is the one the enclosing instance passes through, so what stands below it is a fill of that
  // instance and the instance that stands in the fill is the one that writes the attribute.
  let r = o;
  let inst = isInstance(o) ? o : -1;
  let viaSlot = false;
  let inFill = false;
  for (;;) {
    // An instance that fills a node slot or a template slot of an instance around it (UI-WEB-525) is where the climb stops: what stands in the fill belongs to the
    // filling instance and not to the instance whose expansion holds the place, so the filling instance is the one that writes the attribute.
    if (judge !== undefined && judge.isFill !== undefined && isInstance(r) && judge.isFill(r)) { inFill = true; inst = r; break; }
    const p = els[r].parent >= 0 ? owner[els[r].parent] : -1;
    if (p < 0 || p === top) {
      if (top >= 0) return needClosed ? inClosedFill(els, i, top) : true;
      break;
    }
    if (isInstance(p)) {
      if (viaSlot || inOpenFillOf(r, p)) { inFill = true; break; }
      inst = p;
    } else if (inFillOf(r, p)) {
      viaSlot = true;
    }
    r = p;
  }
  if (judge === undefined) return true;
  return inFill ? inst >= 0 && judge(inst, i) : isInstance(r) && judge(r, i);
}
// UI-WEB-542: whether the element `i` lies inside the fill of a closed slot of the sample whose own element is `top`, written or implicit (UI-WEB-435), with
// no fill of an opened slot between it and `top`. The slots that hold `i` are read from the outermost down: a slot with `data-ds-closed-slot` starts a
// closed fill, a slot inside a closed fill stays closed (it holds an element, so it is closed implicitly, UI-WEB-437) unless it carries
// `data-ds-open-slot`, and any other slot is an open fill, whose content is the instance's own and stays open down to `i`.
function inClosedFill(els, i, top) {
  const chain = [];
  for (let a = els[i].parent; a > top; a = els[a].parent) if (els[a].attrs.has('data-ds-slot')) chain.push(a);
  let state = 'none';
  for (let k = chain.length - 1; k >= 0; k--) {
    const e = els[chain[k]];
    if (state === 'open') break;
    if (state === 'none') state = closedName(e) !== null ? 'closed' : 'open';
    else if (closedName(e) === null && openName(e) !== null) state = 'open';
  }
  return state === 'closed';
}
// UI-WEB-543: why the attribute `data-ds-open-slot` on `e` is refused, or null: the first of three reasons that holds. `passed` tells whether the element stands
// at a place of UI-WEB-542 and UI-WEB-544.
const openReason = (e, passed) => {
  if (!passed) return 'outside a closed fill';
  if (e.attrs.has(CLOSED)) return 'closed and opened on one node';
  return openName(e) === null ? 'no slot record of that name on the node' : null;
};
// The elements of `els` (one parsed file, `owner` the nearest `data-ds` of each) that carry a refused `data-ds-open-slot`, in document order: [{e, why}].
// `roots`, `scope` and `judge` are those of closedRefusals; `judge` here asks whether the expansion of an instance writes the open attribute at the node.
function openRefusals(els, owner, roots, scope = null, judge = undefined) {
  const out = [];
  for (const e of els) {
    if (!e.attrs.has(OPEN)) continue;
    if (scope !== null && (e.start < scope.start || e.start >= (scope.end === null ? Infinity : scope.end))) continue;
    const R = roots.find((r) => e.start >= r.start && e.start < (r.end === null ? Infinity : r.end));
    const passed = passedPlace(els, owner, e.index, R === undefined ? -1 : R.index, judge, true);
    const why = openReason(e, passed);
    if (why !== null) out.push({ e, why });
  }
  return out;
}
// UI-WEB-403, UI-WEB-545: the first refusal of either attribute in document order, a refused closed slot before a refused open slot on one element: {kind, why}
// or null. `kind` is the text that names the attribute in the reason of a sample that is no source.
function firstSlotRefusal(els, owner, roots, scope = null, closedJudgeFn = undefined, openJudgeFn = undefined) {
  const list = [];
  for (const r of closedRefusals(els, owner, roots, scope, closedJudgeFn)) list.push({ at: r.e.start, rank: 0, kind: 'closed', why: r.why });
  for (const r of openRefusals(els, owner, roots, scope, openJudgeFn)) list.push({ at: r.e.start, rank: 1, kind: 'open', why: r.why });
  list.sort((a, b) => a.at - b.at || a.rank - b.rank);
  return list.length === 0 ? null : list[0];
}
// The elements of `els` (one parsed file, `owner` the nearest `data-ds` of each) that carry a refused `data-ds-closed-slot`, in document order:
// [{e, why}]. `roots` are the own elements of the sample the file holds (none in a screen or a layout, where the instances written in it are
// the nested roots); `scope` limits the judgement to the elements that start inside it, the root of one element sample.
function closedRefusals(els, owner, roots, scope = null, judge = undefined) {
  const out = [];
  for (const e of els) {
    if (!e.attrs.has(CLOSED)) continue;
    if (scope !== null && (e.start < scope.start || e.start >= (scope.end === null ? Infinity : scope.end))) continue;
    const R = roots.find((r) => e.start >= r.start && e.start < (r.end === null ? Infinity : r.end));
    // A node outside every own element of the file (a stage around the sample, as a screen has no own element at all) is judged by the instance that
    // writes it, whatever stands around that instance (UI-WEB-427): the climb has no own element to reach there.
    const passed = passedPlace(els, owner, e.index, R === undefined ? -1 : R.index, judge);
    const why = closedReason(e, passed);
    if (why !== null) out.push({ e, why });
  }
  return out;
}
// The step of the identity of a node of a closed fill (UI-WEB-431): the tag name, except at a nested root whose element lists `ownedTags`, where
// an instance may write another tag of the list (UI-WEB-448) and the step is the element ID instead, so the node stays the same node. `tagsOf` is
// null when no element of the palette lists tags.
const tagSeg = (els, tagsOf) => (i) => {
  if (tagsOf === null || !hasDs(els[i])) return els[i].name;
  const id = tagIdOf(els[i].attrs.get('data-ds'));
  return tagsOf(id).length > 0 ? `#${id}` : els[i].name;
};
// The nodes of the closed fills in the markup below `root` of one parsed text (UI-WEB-430, UI-WEB-431, UI-WEB-437). A closed fill is the content of the
// slot element of an instance that carries a valid `data-ds-closed-slot`, or, inside a closed fill, of a slot whose content holds any element (closed
// implicitly, UI-WEB-437: the author writes no attribute for it; a slot of text only passes through as a mark); the content of any other slot is opaque and everything under it is
// left out. `cp` maps each element that lies in a closed fill to its identity, the path from the outermost closed slot element (its path in the text
// and its tag, then the tag and the position among the element children of the parent at each step), so a node is told by where it stands and never by
// a name. `implicit` holds the slot elements closed implicitly. `eligible(i)` tells whether a mark on element `i` is a mark of X: the nearest `data-ds`
// ancestor-or-self is a nested root that lies inside the fill, and `i` is not in the fill of that root's own slot (a closed slot of the nested root is
// that fill again, read at its own nodes). `isInst(o)` tells whether the `data-ds` element `o` is an instance, whose slot elements hold fills, and
// `paths` is `elementPaths` of `root`; `segOf(i)` is the step that names element `i` in an identity (its tag name by default).
// `lenient` is for an instance written in a file: whether a slot is closed is the sample's to say, never the
// instance's (an instance that predates the attribute, or fills a slot that the sample closes implicitly, holds other content there), so no slot
// there is opaque and every node is read; only the nodes at the identities of the sample's marks are ever looked up.
// UI-WEB-519: `skip(i)` tells an element that takes no position among the element children of its parent: 1 a template slot of the sample (an unfilled one
// is no node of the instance, so the later siblings pair in order whether it is filled or not; it stays in `cp` and `place`), 2 an element of an instance
// that fills a template slot (it stands at the place of the template, takes no position and is no node of a mark: it is left out of `cp`, found by `place`).
function closedNodes(els, owner, root, isInst, paths, lenient = false, segOf = (i) => els[i].name, ownSlot = () => false, skip = null) {
  const end = els[root].end === null ? Infinity : els[root].end;
  const cp = new Map();
  // UI-WEB-494: the place of each node of a fill, the identity of its parent and its position among the element children, with no tag of its own: an
  // element that fills a node slot of an own fill stands at the place of the nested node, whatever its tag.
  const place = new Map();
  const dead = new Set();
  const implicit = new Set();
  const kids = new Map();
  const isFillEl = (a) => els[a].attrs.has('data-ds-slot') && owner[a] >= 0 && isInst(owner[a]);
  for (let i = root + 1; i < els.length && els[i].start < end; i++) {
    const p = els[i].parent;
    const pos = kids.get(p) || 0;
    const skipped = skip === null ? 0 : skip(i);
    if (skipped === 0) kids.set(p, pos + 1);
    if (dead.has(p)) { dead.add(i); continue; }
    let base = null;
    if (isFillEl(p)) {
      // UI-WEB-538: the content of a slot that `data-ds-open-slot` opens is the instance's own and opaque to X, as the content of an open fill.
      if (!lenient && openName(els[p]) !== null && closedName(els[p]) === null) { dead.add(i); continue; }
      if (!lenient && closedName(els[p]) === null && !ownSlot(p)) {
        // A child element below a slot inside a closed fill: the slot holds an element, so it is closed implicitly (UI-WEB-437); a slot of text
        // only has no child element, so this line is never reached for it and it stays a mark.
        if (cp.has(p)) implicit.add(p);
        else { dead.add(i); continue; }
      }
      base = cp.has(p) ? cp.get(p) : `${paths.get(p)}<${els[p].name}>`;
    } else if (cp.has(p)) base = cp.get(p);
    if (base !== null) {
      if (skipped !== 2) cp.set(i, `${base}/${segOf(i)}[${pos}]`);
      place.set(i, `${base}/[${pos}]`);
    }
  }
  const eligible = (i) => {
    const o = owner[i];
    if (!cp.has(i) || o < 0 || !cp.has(o)) return false;
    for (let a = els[i].parent; a >= o; a = els[a].parent) if (isFillEl(a)) return false;
    return true;
  };
  // UI-WEB-472: a node inside an own fill (a closed fill, or the fill of a slot that is no mark of X) whose nearest `data-ds` is a nested root,
  // whatever fill of that root lies between: its text entries and owned attributes are marks of X as well. Its `data-ds-slot` record is no mark.
  const eligibleOwn = (i) => cp.has(i) && owner[i] >= 0 && owner[i] !== root;
  return { cp, eligible, eligibleOwn, implicit, place };
}
// UI-WEB-248: a name that no sample may declare as an attribute an instance owns, whatever the stylesheets read.
// UI-WEB-264: the kind that a refused name is, in the reason of the finding.
const deniedKind = (n) => (n === 'class' || n === 'hidden' ? `${n} is never owned by an instance` : (n === 'style' ? 'style is owned only on the root of a sample whose element lists customProperties' : (n === 'data-ds' || n.startsWith('data-ds-') ? 'a data-ds attribute is a mark of the layer' : 'a text-valued attribute is overridden with data-ds-text')));
// One line, never empty: the reason ends a finding line (UI-WEB-263).
const oneLine = (t) => String(t).replace(/[\r\n\v\f\u0085\u2028\u2029]+/g, ' ').trim() || 'unusable sample';
// UI-WEB-380: `style` is admitted (`styleOk`) only on the root of a sample whose element lists custom properties; the caller decides.
const deniedByName = (n, styleOk = false) => n === 'class' || (n === 'style' && !styleOk) || n === 'hidden' || n === 'data-ds' || n.startsWith('data-ds-') || ATTRS.has(n);

// UI-WEB-261, UI-WEB-262: the names that the stylesheets block for one element -> the reads that block each, [{rel, via}] in the order of the
// stylesheets. `sheets` is [{rel, reads}] (`attributeReads` of each file), `styles` the resolved `styles` pointers of the element. A global
// read blocks the name for every element; a local one only for an element whose `styles` hold the file (the element that owns the file and
// every element that extends it). So the result is always a subset of the palette-wide set of names that the sheets read (UI-WEB-262).
// The reads of each sheet, deduplicated by name and way of reading once per run (not once per element): `all` for an element that holds
// the sheet, `glob` (the global reads alone) for every other; `globals` lists the sheets that have a global read and `byRel` finds a
// sheet by its file. A local read that repeats a global one is kept in `all` only where it comes first, as the walk over one sheet did.
const prepared = new WeakMap();
function prepareSheets(sheets) {
  let p = prepared.get(sheets);
  if (p !== undefined) return p;
  const dedupe = (reads) => {
    const seen = new Set();
    const out = [];
    for (const r of reads) {
      const key = `${r.name}\0${r.via}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name: r.name, via: r.via });
    }
    return out;
  };
  const list = sheets.map(({ rel, reads }) => ({ rel, all: dedupe(reads), glob: dedupe(reads.filter((r) => !r.local)) }));
  const byRel = new Map();
  const globals = [];
  list.forEach((sh, i) => {
    if (!byRel.has(sh.rel)) byRel.set(sh.rel, []);
    byRel.get(sh.rel).push(i);
    if (sh.glob.length > 0) globals.push(i);
  });
  p = { list, byRel, globals };
  prepared.set(sheets, p);
  return p;
}
function blockedNames(sheets, styles) {
  const { list, byRel, globals } = prepareSheets(sheets);
  // Only the sheets with a global read and the sheets the element holds can block anything, walked in the order of the sheets.
  const held = new Set();
  for (const rel of styles) for (const i of byRel.get(rel) || []) held.add(i);
  const walk = new Set([...globals, ...held]);
  const blocked = new Map();
  for (const i of [...walk].sort((x, y) => x - y)) {
    const sh = list[i];
    for (const r of held.has(i) ? sh.all : sh.glob) {
      if (!blocked.has(r.name)) blocked.set(r.name, []);
      blocked.get(r.name).push({ rel: sh.rel, via: r.via });
    }
  }
  return blocked;
}
// The reasons of a refused declaration (UI-WEB-264), shared by the instance that reads a sample and by the judgement of the sample itself
// (UI-WEB-370), so the same declaration reads the same in both.
const deniedReason = (n, id) => `owned attribute ${JSON.stringify(n)} is refused for ${id}: ${deniedKind(n)}`;
// The reason that a stylesheet blocks a name of `list` for the element `id` (UI-WEB-249, UI-WEB-261), or null: the stylesheets are asked
// only when the list names something, and a list that cannot be verified is refused whole.
function sheetRefusal(list, readSheets, id) {
  if (list.length === 0) return null;
  const read = readSheets(id);
  if (read === null) return `owned attribute ${JSON.stringify(list[0])} cannot be verified for ${id}: a stylesheet of the palette cannot be read or parsed`;
  const bad = list.find((n) => read.has(n));
  if (bad !== undefined) return `owned attribute ${JSON.stringify(bad)} is read for ${id} by ${read.get(bad).map((r) => `${r.rel}: ${r.via}`).join('; ')}`;
  return null;
}
const NO_ELEMENTS = new Set();
const NO_PROPERTIES = [];
const NO_TAGS = [];

// The declaration in force on an element of a sample (UI-WEB-604): the names of its `data-ds-attr` in their order, then the names of `listed`
// (the `ownedAttributes` of the element, given for the root of its sample only, UI-WEB-603) that it does not hold.
const declaredOn = (e, listed) => {
  const own = tokens(e.attrs.get('data-ds-attr'));
  return own.concat(listed.filter((n) => !own.includes(n)));
};

// The `ownedAttributes` that the OWN spec of the element `id` lists (UI-PAL-40, UI-PAL-41); none for an element the palette lacks.
const ownedAttributesOf = (palette, id) => (palette.has(id) && Array.isArray(palette.get(id).ownedAttributes) ? palette.get(id).ownedAttributes : NO_PROPERTIES);

// UI-WEB-606: the reason that UI-WEB-248 gives for the first name of the `ownedAttributes` of `id` that it refuses, or null. Judged name by name,
// in the order of the list, so the first refused one is reported whatever refuses it.
function listedRefusal(palette, id, readSheets) {
  const styleOk = customPropertiesOf(palette, id).length > 0;
  for (const n of ownedAttributesOf(palette, id)) {
    const why = deniedByName(n, n === 'style' && styleOk) ? deniedReason(n, id) : sheetRefusal([n], readSheets, id);
    if (why !== null) return why;
  }
  return null;
}

// The tag name of the start tag of `el` as written, letter case included: an owned root tag is compared and written as it stands (UI-WEB-407).
const startName = (text, el) => text.slice(el.start + 1, markup.nameEnd(text, el));
// The span of the name in the end tag of `el` (what the scanner matched to the start tag), or null for an element with no end tag.
function endNameSpan(text, el) {
  if (!el.closed || el.void) return null;
  let from = el.closeStart + 2;
  let to = text.indexOf('>', el.closeStart);
  while (from < to && markup.HTML_SPACE.test(text[from])) from++;
  while (to > from && markup.HTML_SPACE.test(text[to - 1])) to--;
  return { start: from, end: to };
}
// The reason that a root tag is outside the list of its element (UI-WEB-410): it names `root tag`, the tag as written, the element and the list.
const rootTagReason = (tag, id, list) => `root tag ${JSON.stringify(tag)} is not in ownedTags of ${id}: ${list.join(',')}`;

// UI-WEB-381: the first refusal of an owned `style` value against the custom properties `props` that the element lists, or null.
// {property} is a name that is not listed or a value with a brace, {shape} a value of the wrong shape (the reason says which). The value is
// read as declarations `<name>: <value>` separated by `;`, white space of HTML around each part and one `;` after the last allowed; what a
// value means is never judged, so a value is anything without a brace (a `;` cannot be in it, it splits the declarations).
function styleRefusal(value, props) {
  // UI-WEB-389: a browser decodes character references (`&#59`, `&#x3b`, `&#58`, `&semi;`) before it reads the declarations and the tool
  // decodes none, so any `&` could hide a declaration from this judgement: it is refused first, as a shape that names no property.
  if (value.includes('&')) return { shape: 'the value holds "&", and a character reference is never decoded' };
  const parts = value.split(';');
  for (let k = 0; k < parts.length; k++) {
    const part = markup.htmlTrim(parts[k]);
    if (part === '') {
      // Empty: valid as the whole value or after the last `;`; a `;` with nothing before it, or two in a row, is the wrong shape.
      if (parts.length === 1 || k === parts.length - 1) continue;
      return { shape: 'a ";" has no declaration before it' };
    }
    const colon = part.indexOf(':');
    if (colon < 0) return { shape: `the declaration ${JSON.stringify(part)} has no ":"` };
    const name = markup.htmlTrim(part.slice(0, colon));
    if (name === '') return { shape: `the declaration ${JSON.stringify(part)} has no property name` };
    // A name with white space inside is no property name (UI-WEB-389): a wrong shape, so that the entry of a finding stays one word.
    // The line breaks of Unicode count as well, so that no entry of a finding can break its line (UI-WEB-263).
    if (/[ \t\n\r\f\v\u0085\u2028\u2029]/.test(name)) return { shape: `the declaration ${JSON.stringify(part)} has an invalid property name` };
    if (!props.includes(name)) return { property: name, why: 'is not listed in customProperties' };
    if (/[{}]/.test(part.slice(colon + 1))) return { property: name, why: 'has a value that holds "{" or "}"' };
  }
  return null;
}
// The reason of a refused `style` value of a sample (UI-WEB-382), and the entry of the finding of an instance (UI-WEB-383).
const styleReason = (r, id) => (r.property !== undefined
  ? `owned attribute "style" is refused for ${id}: the property ${JSON.stringify(r.property)} ${r.why}`
  : `owned attribute "style" is refused for ${id}: the value of style is unparsable, ${r.shape}`);
const styleEntry = (r) => (r.property !== undefined ? r.property : 'style');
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

// The custom properties that the OWN spec of the element `id` lists (UI-PAL-17, UI-PAL-18); none for an element the palette lacks.
const customPropertiesOf = (palette, id) => (palette.has(id) && Array.isArray(palette.get(id).customProperties) ? palette.get(id).customProperties : NO_PROPERTIES);
// The root tags that the OWN spec of the element `id` lists (UI-PAL-19, UI-PAL-20); none for an element the palette lacks.
const ownedTagsOf = (palette, id) => (palette.has(id) && Array.isArray(palette.get(id).ownedTags) ? palette.get(id).ownedTags : NO_TAGS);

function parseArgs(argv) {
  const o = { command: null, root: process.cwd(), only: [], elements: null, release: false, dryRun: false, paths: [] };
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
    // A word that is no option and no value is a path of `convert` (UI-WEB-320); the other commands take none.
    else if (o.command === 'convert') o.paths.push(a);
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
  // UI-ROOT-5: the project root is the application root, whichever directory the command starts in.
  o.root = uiRoot.appRootOf(o.root);
  return o;
}

// The scope of the paths of `convert` (UI-WEB-320 to UI-WEB-323): null for no path, else the test of a sample file (a path relative to the
// root, with `/`) that lies under at least one path. A path is resolved against the current directory and normalised as text, no link is
// followed; it is a usage error when it is empty, names nothing or is not the root nor below it. The first bad one is named as it was given.
function pathScope(root, paths) {
  if (paths.length === 0) return null;
  const rels = [];
  for (const given of paths) {
    if (given === '') throw new UsageError('convert: a path is empty');
    // UI-ROOT-5: a path that exists from the working directory is taken as written, else it is looked for below the application root.
    const abs = uiRoot.argPath(root, given);
    const rel = path.relative(root, abs);
    if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new UsageError(`convert: the path ${JSON.stringify(given)} lies outside the project root ${root}`);
    if (!fs.existsSync(abs)) throw new UsageError(`convert: the path ${JSON.stringify(given)} does not exist`);
    rels.push(rel === '' ? '' : rel.split(path.sep).join('/'));
  }
  // A directory covers a file by whole leading path components (`ui/a` holds `ui/a/x.html`, not `ui/ab/z.html`).
  return (rel) => rels.some((r) => r === '' || rel === r || rel.startsWith(`${r}/`));
}

// ---------------------------------------------------------------------------
// Small readers
// ---------------------------------------------------------------------------

const tagIdOf = (raw) => markup.htmlTrim(raw).split('@')[0];
const tokens = markup.htmlTokens;
// An element tagged with a non-empty ID, as the class-ownership scanner reads `data-ds` (UI-WEB-74).
const hasDs = (el) => el.attrs.has('data-ds') && tagIdOf(el.attrs.get('data-ds')) !== '';
const spanOf = (el, name) => el.spans.find((s) => s.name === name);
// UI-WEB-511, UI-WEB-523: a `template` is never a content slot or a plain slot, whatever it holds: its `data-ds-slot` is a mark of X only as a template slot
// (`tplSlotName`), and any other `template` that carries one stays the markup of the sample as written.
const isTpl = (e) => e.name === 'template' && !hasDs(e);
// The name of the template slot that the element `e` is, or null: an empty `template` with an end tag and no `data-ds` or `data-ds-closed-slot`, whose
// `data-ds-slot` is a name of UI-WEB-174. Nothing between the tags, not even whitespace (UI-WEB-511).
// UI-WEB-512: whether the element `i` lies inside an element of the own markup of the root `root` that carries `data-ds-slot`, a content slot of X: a `template`
// in its default content is no template slot, since an instance replaces that content whole.
const underOwnSlot = (els, owner, i, root) => {
  for (let a = els[i].parent; a >= root && a >= 0; a = els[a].parent) if (els[a].attrs.has('data-ds-slot') && owner[a] === root) return true;
  return false;
};
// UI-WEB-525, UI-WEB-527: the name that the element `e` records as the fill of a node slot or a template slot of the instance around it, or null: its
// `data-ds-fill`, else its `data-ds-slot`. The second is the fill only where the element marks no slot of that name (judged by the callers that know the
// sample of the element), and when both stand, the `data-ds-slot` is the record of the element's own sample (UI-WEB-526).
const FILL = 'data-ds-fill';
const fillNameOf = (e) => (e.attrs.has(FILL) ? markup.htmlTrim(e.attrs.get(FILL)) : (e.attrs.has('data-ds-slot') ? markup.htmlTrim(e.attrs.get('data-ds-slot')) : null));
// UI-WEB-526, UI-WEB-527: set by `run` for the length of one run (its body never awaits, so no other run interleaves): whether the instance `e` is of an element whose sample
// marks `name` as a slot, content or node; null outside a run.
let ownMarksOfInstance = null;
// The name of the template slot of `names` that the element `e` records a fill of, or null: an element takes no position among its siblings where it fills a template slot
// (UI-WEB-519). A `data-ds-slot` on an instance of an element that marks that name is the record of that instance (UI-WEB-527) and the element is no filler by it.
const skipNameOf = (e, names) => {
  const n = fillNameOf(e);
  if (n === null || !names.has(n)) return null;
  if (!e.attrs.has(FILL) && ownMarksOfInstance !== null && hasDs(e) && e.attrs.has('data-ds-state') && ownMarksOfInstance(e, n)) return null;
  return n;
};
const tplSlotName = (e) => {
  if (!isTpl(e) || !e.attrs.has('data-ds-slot') || e.attrs.has(CLOSED) || !e.closed || e.void || e.tagEnd !== e.closeStart) return null;
  const name = markup.htmlTrim(e.attrs.get('data-ds-slot'));
  return NAME_RE.test(name) ? name : null;
};
// UI-WEB-514: the edit that removes a template slot that no instance fills: the template from its start tag to its end tag with the whitespace before it, as
// the expansion removes every mark that is neither overridden nor filled (UI-WEB-177).
const tplRemoval = (T, e) => {
  let from = e.start;
  while (from > 0 && markup.HTML_SPACE.test(T[from - 1])) from--;
  return { start: from, end: e.end, insert: '' };
};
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
// UI-WEB-519: `skipName(i)` is the name of a template slot that element `i` is, in the sample, or fills, in an instance, else null. Such an element takes no
// position among its siblings, so the later siblings have one path whether the point is filled or not, and its own path carries the name (`<n>t<name>`), the
// same in the sample and in the instance that fills it, and never equal to the path of a sibling.
function elementPaths(els, first, skipName = null) {
  const end = els[first].end === null ? Infinity : els[first].end;
  const paths = new Map([[first, 'r']]);
  const kids = new Map();
  for (let i = first + 1; i < els.length && els[i].start < end; i++) {
    const p = els[i].parent;
    const n = kids.get(p) || 0;
    const t = skipName === null ? null : skipName(i);
    if (t === null) { kids.set(p, n + 1); paths.set(i, `${paths.get(p)}.${n}`); } else paths.set(i, `${paths.get(p)}.${n}t${t}`);
  }
  return paths;
}
// The `skipName` of a sample (`idx`: its template slots outside every fill), and of an instance that fills the template slots `names`.
const sampleSkip = (els, idx) => (i) => (idx.has(i) ? tplSlotName(els[i]) : null);
// `top` holds the names of the template slots outside every fill, which an element whose parent belongs to the root `root` fills, and `fill` those inside a
// fill, which any other element fills: a content slot of the own markup that bears a name that a template slot of a fill bears is no filler.
const instSkip = (els, owner, root, top, fill) => (((top === undefined || top === null || top.size === 0) && (fill === undefined || fill === null || fill.size === 0)) ? null : (i) => {
  const names = owner[els[i].parent] === root ? top : fill;
  return names !== undefined && names !== null ? skipNameOf(els[i], names) : null;
});

// What an instance written in `text` says (UI-WEB-176): its element, state, extension flag, overrides, fills, owned attributes and
// classes. The text and slot records of the elements below the root are read wherever readMarks lets a mark pass through a nested
// root (UI-WEB-330); a fill is opaque, so what lies inside a filled slot is not read for marks (its instances are judged on their own), but for
// the fill of a closed slot, whose marks are read apart below as `closedRec` (UI-WEB-430).
function readInstance(file, el, tagsOf = null) {
  const wantTags = tagsOf !== null;
  const { text, els, owner } = file;
  // The names of `data-ds-state` in the order written (UI-WEB-218); `state` is their comma-joined token that every finding
  // prints (UI-WEB-226), `record` what the expansion writes back (set once the names are judged: UI-WEB-219).
  const names = tokens(el.attrs.get('data-ds-state'));
  const inst = {
    el,
    fileEls: els,
    id: tagIdOf(el.attrs.get('data-ds')),
    names,
    state: names.join(','),
    record: names.join(' '),
    extension: el.attrs.has('data-ds-change') && hasChange(el.attrs.get('data-ds-change')),
    overrides: [],
    fills: [],
    // [{path, names, texts, style}]: the owned attributes listed on an element (UI-WEB-251); `texts` maps a name to the attribute as written
    // (name to end of value, UI-WEB-252) or to null when the element has no such attribute.
    owned: [],
    classes: tokens(el.attrs.get('data-ds-class')),
    rootClasses: tokens(el.attrs.get('class')),
  };
  const listing = [];
  // The place of an element of the instance as the path of UI-WEB-177, found once.
  let pathMap = null;
  inst.pathOf = (i) => { if (pathMap === null) pathMap = elementPaths(els, el.index, instSkip(els, owner, el.index, inst.tplTop, inst.tplNames)); return pathMap.get(i); };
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
  // A content text that holds "<" is a value only where the sample lets the node hold phrasing markup (UI-WEB-656): the expansion judges it.
  const markupOf = (e, entry) => {
    if (entry.includes('@') || !e.closed || e.void) return null;
    const content = text.slice(e.tagEnd, e.closeStart);
    return content.includes('<') ? { markup: content, lo: e.tagEnd, hi: e.closeStart } : null;
  };
  let skipUntil = -1;
  // The nested roots outside every fill (UI-WEB-412), read only when some element of the palette lists `ownedTags`.
  const nestedRoots = [];
  for (let i = el.index; i < els.length && (i === el.index || els[i].start < el.end); i++) {
    const e = els[i];
    if (e.start < skipUntil) continue;
    if (wantTags && i !== el.index && hasDs(e)) nestedRoots.push(i);
    // A node of a nested root outside every slot is read as well: its text and slot records are marks of this instance's element
    // too, where the sample lets them pass through (UI-WEB-176, UI-WEB-330), and so are the owned attributes that the sample passes through
    // (UI-WEB-453): the expansion judges the record of such a node against the sample, never this reader (UI-WEB-456).
    // A slot read below skips its content, so a node in a fill is never reached here.
    const own = i === el.index || ownerIsRoot(i);
    if (e.attrs.has('data-ds-text')) {
      for (const entry of tokens(e.attrs.get('data-ds-text'))) inst.overrides.push({ entry, value: valueOf(e, entry), at: own ? null : i, idx: i, ...markupOf(e, entry) });
    }
    if (e.attrs.has('data-ds-attr')) listing.push(i);
    // UI-WEB-525: `data-ds-fill` on an element whose parent belongs to the own markup of this instance is the record of a fill of a node slot or a template slot
    // of the sample; below a nested root it is the record of that root's instance (UI-WEB-533, UI-WEB-534), and on the root itself it is the record of the
    // instance around this one. The element is the fill whole, so what lies in it is read by no one here.
    const fillHere = i !== el.index && e.attrs.has(FILL) && e.parent >= 0 && owner[e.parent] === el.index;
    if (e.attrs.has('data-ds-slot')) {
      // `idx`, `es` and `ee`: the element itself, which is the fill of a node slot of the sample (UI-WEB-486); An element with no end tag never gets here: it refuses the file (nothing is cut on a guess).
      inst.fills.push({ name: markup.htmlTrim(e.attrs.get('data-ds-slot')), lo: e.tagEnd, hi: e.closeStart, ok: e.closed && !e.void, at: own ? null : i, closed: closedName(e) !== null, open: openName(e) !== null, idx: i, es: e.start, ee: e.end, tag: e.name, rec: 'slot', alsoFill: fillHere });
      skipUntil = e.closed ? e.end : Infinity;
    }
    if (fillHere) {
      inst.fills.push({ name: markup.htmlTrim(e.attrs.get(FILL)), lo: e.tagEnd, hi: e.closeStart, ok: e.closed && !e.void, at: own ? null : i, closed: false, open: false, idx: i, es: e.start, ee: e.end, tag: e.name, rec: 'fill', alsoFill: false });
      skipUntil = e.closed ? e.end : Infinity;
    }
  }
  // The place of a passed-through record in the instance, as the path of its element: the expansion judges it against the sample.
  if (inst.overrides.some((x) => x.at !== null) || inst.fills.some((x) => x.at !== null)) {
    const paths = elementPaths(els, el.index);
    for (const x of inst.overrides) if (x.at !== null) x.path = paths.get(x.at);
    for (const x of inst.fills) if (x.at !== null) x.path = paths.get(x.at);
  }
  // UI-WEB-519: the paths again once the template slots of the sample are known (`inst.tplNames`), where an element that fills one takes no position.
  inst.repath = () => {
    pathMap = null;
    const paths = elementPaths(els, el.index, instSkip(els, owner, el.index, inst.tplTop, inst.tplNames));
    for (const x of inst.overrides) if (x.at !== null) x.path = paths.get(x.at);
    for (const x of inst.fills) if (x.at !== null) x.path = paths.get(x.at);
    if (inst.tags !== undefined) for (const t of inst.tags) t.path = paths.get(t.index);
    for (const o of inst.owned) o.path = paths.get(o.at);
  };
  // The root tag of the instance as written and the tags of its nested roots by place (UI-WEB-407, UI-WEB-412): the tag is the whole of the
  // choice, so no record is read for it (UI-WEB-413).
  if (wantTags) {
    const endSpan = endNameSpan(text, el);
    inst.rootTag = { name: startName(text, el), end: endSpan === null ? null : text.slice(endSpan.start, endSpan.end), void: el.void === true };
    const paths = nestedRoots.length > 0 ? elementPaths(els, el.index) : null;
    inst.tags = nestedRoots.map((i) => {
      const e = els[i];
      const span = endNameSpan(text, e);
      return { index: i, path: paths.get(i), id: tagIdOf(e.attrs.get('data-ds')), name: startName(text, e), end: span === null ? null : text.slice(span.start, span.end), void: e.void === true };
    });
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
      // `nested`: the record of a node below a nested root, which is the nested instance's own wherever the sample passes no name through.
      inst.owned.push({ at: i, path: paths.get(i), names, texts, style: els[i].attrs.has('style') ? els[i].attrs.get('style') : null, nested: i !== el.index && owner[i] !== el.index, tag: els[i].name, ds: hasDs(els[i]) ? tagIdOf(els[i].attrs.get('data-ds')) : null });
    }
  }
  // UI-WEB-430, UI-WEB-432: what the instance holds at each node of a closed fill that may carry a mark of X, by the identity of the node
  // (UI-WEB-431): {texts: entry -> value or null, slot: {name, lo, hi, ok} or null, attrs: name -> the attribute as written or null}. A record
  // here is never an override or a fill of the instance, so it is never `EMBED-NO-TARGET` or `EMBED-NO-SLOT`: the expansion pairs it with a mark
  // of the sample or drops it (UI-WEB-436). Whether a slot is closed is the sample's to say (UI-WEB-437), so the instance is read once the sample
  // is known to hold a closed mark, and in full: an instance that predates the attribute holds none, and its values are no less its own.
  let cRec = null;
  inst.closedRec = () => {
    if (cRec !== null) return cRec;
    cRec = new Map();
    const isInst = (o) => o >= 0 && o !== el.index && tokens(els[o].attrs.get('data-ds-state') || '').length > 0;
    const cn = closedNodes(els, owner, el.index, isInst, elementPaths(els, el.index, instSkip(els, owner, el.index, inst.tplTop, inst.tplNames)), true, tagSeg(els, tagsOf), () => false, fillSkip(els, inst.tplNames));
    for (const [i, at] of cn.cp) {
      const strict = cn.eligible(i);
      if (!strict && !cn.eligibleOwn(i)) continue;
      const e = els[i];
      // `fill`: the name of a `data-ds-fill` at the node, which names no plain slot or content slot of the sample (UI-WEB-528).
      const rec = { texts: new Map(), markup: new Map(), slot: null, attrs: new Map(), tag: null, fill: e.attrs.has(FILL) ? markup.htmlTrim(e.attrs.get(FILL)) : null };
      // UI-WEB-448: the tag of a nested root as written, paired with a place of the sample by the identity of the node.
      if (wantTags && hasDs(e)) {
        const span = endNameSpan(text, e);
        rec.tag = { index: i, id: tagIdOf(e.attrs.get('data-ds')), name: startName(text, e), end: span === null ? null : text.slice(span.start, span.end), void: e.void === true };
      }
      if (e.attrs.has('data-ds-text')) {
        for (const entry of tokens(e.attrs.get('data-ds-text'))) {
          if (rec.texts.has(entry)) continue;
          rec.texts.set(entry, valueOf(e, entry));
          const held = markupOf(e, entry);
          if (held !== null) rec.markup.set(entry, { ...held, idx: i });
        }
      }
      // UI-WEB-502: an element that carries no `data-ds` of its own inside the fill is the place of a plain slot of the sample (UI-WEB-499), so its record is read
      // as well; `plain` tells it from the slot of a nested instance, whose content the instance in it refreshes itself (UI-WEB-432).
      if ((strict || !hasDs(e)) && e.attrs.has('data-ds-slot') && closedName(e) === null) rec.slot = { name: markup.htmlTrim(e.attrs.get('data-ds-slot')), lo: e.tagEnd, hi: e.closeStart, ok: e.closed && !e.void, plain: !strict };
      if (e.attrs.has('data-ds-attr')) {
        for (const n of tokens(e.attrs.get('data-ds-attr'))) {
          const sp = spanOf(e, n);
          if (!rec.attrs.has(n)) rec.attrs.set(n, sp === undefined ? null : text.slice(sp.start, sp.end));
        }
      }
      cRec.set(at, rec);
    }
    return cRec;
  };
  // UI-WEB-494: the elements of the instance that carry `data-ds-slot` inside an own fill, by place (the node of the sample it may fill): place ->
  // {name, idx, es, ee}. Read once the sample is known to hold a node slot in an own fill, and in full: the own fill is no fill of the instance, so
  // `inst.fills` never holds what stands in it.
  let nPlaces = null;
  inst.nodePlaces = () => {
    if (nPlaces !== null) return nPlaces;
    nPlaces = new Map();
    const tplOrder = new Map();
    const placeOf = ownFillPlaces(els, owner, el.index, tagsOf, inst.tplNames, inst.tplTop);
    const end = el.end === null ? Infinity : el.end;
    for (let i = el.index + 1; i < els.length && els[i].start < end; i++) {
      const e = els[i];
      const name = fillNameOf(e);
      if (name === null || e.end === null) continue;
      const p = placeOf(i);
      if (p === undefined) continue;
      const f = { name, idx: i, es: e.start, ee: e.end, rec: e.attrs.has(FILL) ? 'fill' : 'slot' };
      if (!nPlaces.has(p)) nPlaces.set(p, f);
      // UI-WEB-519: a template slot is told by its place and its name, since two of them may stand at one place (they take no position).
      const order = `${p}#${name}`;
      const k = tplOrder.get(order) || 0;
      tplOrder.set(order, k + 1);
      nPlaces.set(`${order}#${k}`, f);
    }
    return nPlaces;
  };
  // What lies in the content of an inline text of the sample (`places`: the paths of those nodes) is the copy's own markup: nothing in it is a record.
  inst.dropInline = (places) => {
    if (pathMap === null) pathMap = elementPaths(els, el.index, instSkip(els, owner, el.index, inst.tplTop, inst.tplNames));
    const under = new Set();
    for (const [i] of pathMap) {
      const p = els[i].parent;
      if (i !== el.index && (under.has(p) || places.has(pathMap.get(p)))) under.add(i);
    }
    if (under.size === 0) return;
    inst.overrides = inst.overrides.filter((x) => !under.has(x.idx));
    inst.fills = inst.fills.filter((x) => !under.has(x.idx));
    inst.owned = inst.owned.filter((x) => !under.has(x.at));
  };
  return inst;
}
// UI-WEB-494: `placeOf(i)` for the instance `I` of one parsed file: the place of element `i` in an own fill of `I` (the identity of its parent in the fill
// and its position, UI-WEB-431, no tag of its own), or undefined. The content of a slot of `I` itself is no own fill, even where a nested instance stands
// in it: it is a fill of `I`.
// UI-WEB-519: `fillSkip(els, names)`, the `skip` of an instance: an element that carries the name of a template slot of the sample takes no position.
const fillSkip = (els, names) => (names === undefined || names === null || names.size === 0 ? null : (i) => (skipNameOf(els[i], names) !== null ? 2 : 0));
function ownFillPlaces(els, owner, I, tagsOf, tplNames, tplTop) {
  const isInst = (o) => o >= 0 && o !== I && tokens(els[o].attrs.get('data-ds-state') || '').length > 0;
  const { place } = closedNodes(els, owner, I, isInst, elementPaths(els, I, instSkip(els, owner, I, tplTop, tplNames)), true, tagSeg(els, tagsOf), () => false, fillSkip(els, tplNames));
  return (i) => {
    const p = place.get(i);
    if (p === undefined) return undefined;
    for (let a = els[i].parent; a > I; a = els[a].parent) if (els[a].attrs.has('data-ds-slot') && owner[a] === I) return undefined;
    return p;
  };
}

// The edits of the start tag of the root `R` of the sample text `T` that every expansion makes (UI-WEB-178): the marks of the sample
// dropped and the parent classes added to the `class` value. `point` is where the records of the instance go (after the last kept
// attribute) and `classTail` the ` class="..."` that goes there when the sample has no `class` (empty without parent classes). The
// conversion (UI-WEB-194) builds the start tag it compares with from the same edits, so the two cannot drift apart.
function rootEdits(T, R, parentClasses, keepInline = false) {
  const edits = [];
  // `data-ds-text-inline` goes like any mark of the sample (UI-WEB-658), but while a sample is resolved, where it carries the permission outward.
  const own = (n) => OWN_MARKS.includes(n) || (!keepInline && n === markup.INLINE);
  for (const s of R.spans) if (own(s.name)) edits.push(removal(T, R, s));
  const kept = R.spans.filter((s) => !own(s.name));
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

// UI-WEB-453: the names of the record `list` of a node of a nested root that are owned places of the composite: the names that the element of the
// node may declare (UI-WEB-248, judged in the sample of that element and never again here, so a name it refuses is no place and no finding), that is
// a name of a lower-case shape, listed once, that no stylesheet reads for that element; `style` only on the nested root `isRoot` whose element lists
// custom properties (UI-WEB-380). `of` is {blocked: the names the stylesheets block for the element or null, props: its custom properties}, null for
// an element the palette lacks: none then, as when its stylesheets cannot be read.
function nestedPlaceNames(list, isRoot, of) {
  if (of === null || of === undefined || of.blocked === null) return [];
  const styleOk = isRoot && of.props.length > 0;
  return list.filter((n) => NAME_RE.test(n) && list.indexOf(n) === list.lastIndexOf(n) && !deniedByName(n, styleOk) && !of.blocked.has(n));
}

// The marks of the sample of X, read from the markup of its root element `T` (UI-WEB-174, UI-WEB-175, UI-WEB-247): those on the elements
// whose nearest `data-ds` ancestor-or-self is the root, and the text and slot marks that pass through a nested root (an instance of
// another element or an unmarked copy, UI-WEB-330): a node of a nested root counts unless it lies in the content of a slot of an instance,
// which is a fill and belongs to the instances in it (UI-WEB-190); the content of a slot of X itself or of an unmarked copy is no fill. An
// owned attribute declaration passes through a nested root outside every fill, when its own element may declare the name (UI-WEB-453, into
// `owned` and `nestedOwned`, judged by `nestedOf(<element id>)`: {blocked: the names the stylesheets block for it or null, props: its custom
// properties}, or null), and inside an open fill never
// (UI-WEB-337). `readSheets` returns, for the element `id` of the sample, a Map from each
// lower-case name that a stylesheet blocks for that element (UI-WEB-261) to the reads that block it ([{rel, via}], UI-WEB-262), or null when
// the stylesheets cannot be read (UI-WEB-249); it is called only when a declaration needs it. Returns {error} when the
// sample breaks a rule of the marks, else {texts: entry -> {idx}, slots: name -> idx, slotOf: idx -> name, entriesOf: idx -> [entry],
// owned: idx -> [declared name], ownedByPath: path -> idx, markEls: [idx], through: Set of the idx of the passed-through marks, paths:
// idx -> path or null, recordPaths: Set of the paths of every passed-through node that records a text or a slot, fillPaths: [path of each
// slot element of an instance], rootTags: the list of the own spec of `id` (UI-PAL-19), tagRoots: [{idx, id, path, list}] and tagSet: idx -> list for each
// nested root outside every fill whose element lists tags (UI-WEB-412) or inside a closed fill (UI-WEB-448; those stand in `closedTags` too,
// [{idx, at, id, list}], told by `at`), closed: [{idx, at, entries, slot, owned}] and closedAt: idx -> that
// node, the marks of the nested instances inside the fill of a closed slot (UI-WEB-430), each told by `at`, the identity of its node, never by
// a name (UI-WEB-431)}. A passed-through name is a mark only when exactly one passed-through node records it and the element
// does not mark it on its own markup (UI-WEB-335, UI-WEB-338); any other record stays the nested instance's own and is no finding.
// UI-WEB-485: `nodeSlotOf(e)` tells whether the `data-ds-slot` on the root `e` of a nested instance at the top of the sample is a node slot (the nested
// element marks no slot of that name): `nodeSlots` (name -> idx), `nodeSlotOf` (idx -> name) and `nodeSlotPaths` (path -> name) carry them, and nothing
// of the nested node, its root included, is a mark of X (UI-WEB-190). A name that another slot of the element already holds is {error} (UI-WEB-490).
function readMarks(T, els, readSheets, id, customProps = NO_PROPERTIES, tagsOf = () => NO_TAGS, nestedOf = null, nodeSlotOf = null, listed = NO_PROPERTIES) {
  const owner = new Array(els.length);
  const children = new Array(els.length).fill(0);
  // `inFill[i]`: a strict ancestor of element i carries a slot mark and is an element of an instance (its content is a fill); parents
  // come first, so one pass is enough.
  const inFill = new Array(els.length).fill(false);
  // `opaque[i]`: element i lies in the content of an inline text, so none of its attributes is a mark of X (UI-WEB-656).
  const opaque = new Array(els.length).fill(false);
  const isInstance = (o) => o >= 0 && o !== 0 && tokens(els[o].attrs.get('data-ds-state') || '').length > 0;
  els.forEach((e, i) => {
    owner[i] = hasDs(e) ? i : (e.parent >= 0 ? owner[e.parent] : -1);
    if (e.parent >= 0) {
      children[e.parent]++;
      inFill[i] = inFill[e.parent] || (els[e.parent].attrs.has('data-ds-slot') && isInstance(owner[e.parent]));
      opaque[i] = opaque[e.parent] || els[e.parent].attrs.has(markup.INLINE);
    }
  });
  // UI-WEB-401: an attribute `data-ds-closed-slot` stands on a passed-through node (outside every fill, on a node whose nearest `data-ds`
  // ancestor-or-self is a nested root) and names the `data-ds-slot` of that node. The first refusal in document order breaks the sample
  // (UI-WEB-403).
  // UI-WEB-543, UI-WEB-545: the same for `data-ds-open-slot`; the first refusal in document order breaks the sample, a closed one before an open one on a node.
  const refused = firstSlotRefusal(els, owner, [els[0]]);
  if (refused !== null) return { error: `${refused.kind} slot refused: ${refused.why}` };
  // UI-WEB-485: the node slots are the roots of the instances nested at the top of the sample (the nearest `data-ds` ancestor of the parent is the
  // root) that carry a `data-ds-slot` which the nested element does not mark. Their nodes are default content: nothing in them is a mark of X.
  const nodeEls = new Map();
  if (nodeSlotOf !== null) {
    for (let i = 1; i < els.length; i++) {
      const e = els[i];
      if (!e.attrs.has('data-ds-slot') || opaque[i] || owner[i] !== i || inFill[i] || e.parent < 0 || owner[e.parent] !== 0 || !e.closed || e.void) continue;
      if (nodeSlotOf(e)) nodeEls.set(i, markup.htmlTrim(e.attrs.get('data-ds-slot')));
    }
  }
  // UI-WEB-511, UI-WEB-512: an empty `template` of the own markup of X outside every fill is a node slot whose default content is nothing: told by its
  // name, among the node slots, and a mark of X whatever the nested instances do. A `template` in the content of a slot of X is judged as any mark there.
  const tplIdx = new Set();
  for (let i = 1; i < els.length; i++) {
    const e = els[i];
    if (owner[i] !== 0 || opaque[i] || tplSlotName(e) === null || underOwnSlot(els, owner, i, 0)) continue;
    nodeEls.set(i, tplSlotName(e));
    tplIdx.add(i);
  }
  const marks = { texts: new Map(), slots: new Map(), slotOf: new Map(), entriesOf: new Map(), owned: new Map(), nestedOwned: new Set(), nestedProps: new Map(), ownedByPath: new Map(), markEls: [], through: new Set(), closed: [], closedAt: new Map(), plainSlots: new Map(), tplSlots: new Set(), tplNames: new Set(), tplTop: new Set(), inertTpl: null, nodeSlots: new Map(), nodeSlotOf: new Map(), nodeSlotPaths: new Map(), ownNodes: [], paths: null, recordPaths: new Set(), fillPaths: [], styleProps: null, rootTags: tagsOf(id), listed, tagRoots: [], tagSet: new Map(), closedTags: [], opaque, hasInline: T.includes(markup.INLINE), inlinePaths: new Set() };
  for (const i of tplIdx) { marks.tplSlots.add(i); marks.tplTop.add(tplSlotName(els[i])); }
  marks.tplTopIdx = tplIdx;
  // UI-WEB-523: a `template` of the own markup that carries `data-ds-slot` and is no template slot is no mark of any kind, and the expansion writes it as the
  // sample has it: the instance that holds it is no fill of that name, found by the path of the element (`inertTpl`, filled with the paths below).
  const inertIdx = [];
  for (let i = 1; i < els.length; i++) if (owner[i] === 0 && isTpl(els[i]) && els[i].attrs.has('data-ds-slot') && !tplIdx.has(i)) inertIdx.push(i);
  // UI-WEB-453: the owned places of a passed-through node: `nestedPlaceNames` of its record, for the element that owns the node.
  const nestedProps = new Map();
  const nestedPlaces = (i) => {
    if (nestedOf === null) return null;
    const of = nestedOf(tagIdOf(els[owner[i]].attrs.get('data-ds')));
    const places = nestedPlaceNames(tokens(els[i].attrs.get('data-ds-attr')), hasDs(els[i]), of);
    if (places.includes('style')) nestedProps.set(i, of.props);
    return places.length > 0 ? places : null;
  };
  // The passed-through nodes outside every fill, and how many of them record each name; the names of the element's own markup.
  const passed = [];
  const count = new Map();
  const ownNames = new Set();
  const bump = (key) => count.set(key, (count.get(key) || 0) + 1);
  for (let i = 0; i < els.length; i++) {
    const e = els[i];
    const isOwn = owner[i] === 0;
    if (nodeEls.has(i) || opaque[i]) continue;
    if (!isOwn && (owner[i] < 0 || inFill[i])) continue;
    if (!isOwn) passed.push(i);
    if (e.attrs.has('data-ds-text')) for (const x of tokens(e.attrs.get('data-ds-text'))) { if (isOwn) ownNames.add(`t:${x}`); else bump(`t:${x}`); }
    // A slot that the sample lists as closed is no mark of X and takes no part in the count (UI-WEB-398).
    if (e.attrs.has('data-ds-slot') && closedName(e) === null && !isTpl(e)) { const n = markup.htmlTrim(e.attrs.get('data-ds-slot')); if (isOwn) ownNames.add(`s:${n}`); else bump(`s:${n}`); }
  }
  const isMark = (key) => count.get(key) === 1 && !ownNames.has(key);
  // UI-WEB-490: a node slot holds its name alone, among the slots of the own markup, the records that pass through a nested root and the other node slots.
  const nodeNames = new Set();
  for (const name of nodeEls.values()) {
    if (nodeNames.has(name) || ownNames.has(`s:${name}`) || count.has(`s:${name}`)) return { error: 'node slot refused: name already a slot of the element' };
    nodeNames.add(name);
  }
  const passedSet = new Set(passed);
  marks.passedNodes = passedSet;
  for (let i = 0; i < els.length; i++) {
    const through = passedSet.has(i);
    if (!through && owner[i] !== 0) continue;
    // A template slot is a node slot, no content slot (UI-WEB-511): it has no mark of its own to read here.
    if (nodeEls.has(i) || opaque[i]) continue;
    const e = els[i];
    let marked = false;
    let slotMark = e.attrs.has('data-ds-slot') && closedName(e) === null && !isTpl(e);
    let list = e.attrs.has('data-ds-text') ? tokens(e.attrs.get('data-ds-text')) : null;
    // The owned attributes that a nested root outside every fill, or a node in it, passes through to X (UI-WEB-453, UI-WEB-337).
    const places = through && e.attrs.has('data-ds-attr') ? nestedPlaces(i) : null;
    if (through) {
      if (list !== null) list = list.filter((x) => isMark(`t:${x}`));
      if (slotMark && !isMark(`s:${markup.htmlTrim(e.attrs.get('data-ds-slot'))}`)) slotMark = false;
      if ((list === null || list.length === 0) && !slotMark && places === null) continue;
    }
    if (list !== null && (list.length > 0 || !through)) {
      for (const entry of list) {
        const at = entry.indexOf('@');
        const nm = at < 0 ? entry : entry.slice(0, at);
        if (!NAME_RE.test(nm) || (at >= 0 && !ATTRS.has(entry.slice(at + 1)))) return { error: `mark rule broken: entry ${JSON.stringify(entry)} is not <name> or <name>@<attr>` };
        if (marks.texts.has(entry)) return { error: `mark rule broken: entry ${JSON.stringify(entry)} occurs twice` };
        // An attribute is the place of one entry only: two entries on it would be two edits of one span (UI-WEB-174).
        if (at >= 0 && list.some((x) => x !== entry && x.endsWith(`@${entry.slice(at + 1)}`))) return { error: `mark rule broken: two entries name the attribute ${entry.slice(at + 1)} of one element` };
        if (at < 0) {
          // A text entry stands on an element that holds text only (UI-WEB-174).
          const inline = markup.inlineName(e) === entry;
          if (!e.closed || e.void || (!inline && (children[i] > 0 || T.slice(e.tagEnd, e.closeStart).includes('<'))) || e.attrs.has('data-ds-slot')) return { error: `mark rule broken: entry ${JSON.stringify(entry)} is not on an element that holds text only` };
          const bad = inline ? inlineError(els, i, entry) : null;
          if (bad !== null) return { error: bad };
        }
        // A `<name>@<attr>` entry on an element that lacks `<attr>` marks an optional attribute (UI-WEB-464, UI-WEB-469): no error.
        marks.texts.set(entry, { idx: i });
      }
      marks.entriesOf.set(i, list);
      marked = true;
    }
    if (slotMark) {
      const name = markup.htmlTrim(e.attrs.get('data-ds-slot'));
      if (!NAME_RE.test(name) || marks.slots.has(name) || !e.closed || e.void) return { error: `mark rule broken: slot ${JSON.stringify(name)} is not a unique name on an element with an end tag` };
      marks.slots.set(name, i);
      marks.slotOf.set(i, name);
      marked = true;
    }
    // UI-WEB-603: a listed name counts as declared on the root of the sample, whether or not it holds the mark.
    const listedHere = i === 0 ? listed : NO_PROPERTIES;
    if (!through && (e.attrs.has('data-ds-attr') || listedHere.length > 0)) {
      const list = tokens(e.attrs.get('data-ds-attr'));
      // UI-WEB-380: `style` is admitted on the root of the sample (the first element) when the element lists custom properties.
      const styleOk = i === 0 && customProps.length > 0;
      for (const n of list) {
        if (!NAME_RE.test(n)) return { error: `mark rule broken: owned attribute ${JSON.stringify(n)} is not a lower-case attribute name` };
        if (list.indexOf(n) !== list.lastIndexOf(n)) return { error: `mark rule broken: owned attribute ${JSON.stringify(n)} occurs twice in one declaration` };
        if (deniedByName(n, styleOk)) return { error: deniedReason(n, id) };
      }
      const refused = sheetRefusal(list, readSheets, id);
      if (refused !== null) return { error: refused };
      // UI-WEB-382: a sample that declares `style` never shows a property the element does not list, though its value is no default.
      // A refused listed name is judged per element, never here (UI-WEB-606, UI-WEB-608).
      const inForce = declaredOn(e, listedHere);
      if (inForce.includes('style') && (list.includes('style') || styleOk)) {
        const sv = e.attrs.get('style');
        const bad = sv === undefined ? null : styleRefusal(sv, customProps);
        if (bad !== null) return { error: styleReason(bad, id) };
        marks.styleProps = customProps;
      }
      marks.owned.set(i, inForce);
      marked = true;
    }
    if (places !== null) {
      marks.owned.set(i, places);
      marks.nestedOwned.add(i);
      if (nestedProps.has(i)) marks.nestedProps.set(i, nestedProps.get(i));
      marked = true;
    }
    if (marked) {
      marks.markEls.push(i);
      if (through) marks.through.add(i);
    }
  }
  const slotEls = [];
  for (let i = 0; i < els.length; i++) if (els[i].attrs.has('data-ds-slot') && !opaque[i] && isInstance(owner[i]) && !isTpl(els[i])) slotEls.push(i);
  if (marks.owned.size > 0 || passed.length > 0 || slotEls.length > 0 || nodeEls.size > 0 || inertIdx.length > 0 || marks.hasInline) {
    const paths = elementPaths(els, 0, sampleSkip(els, tplIdx));
    marks.paths = paths;
    for (const i of marks.owned.keys()) marks.ownedByPath.set(paths.get(i), i);
    for (const i of passed) if (els[i].attrs.has('data-ds-text') || els[i].attrs.has('data-ds-slot')) marks.recordPaths.add(paths.get(i));
    for (const i of slotEls) marks.fillPaths.push(paths.get(i));
    if (marks.hasInline) for (const [i, p] of paths) if (els[i].attrs.has(markup.INLINE) && !opaque[i]) marks.inlinePaths.add(p);
    for (const [i, name] of nodeEls) { marks.nodeSlots.set(name, i); marks.nodeSlotOf.set(i, name); marks.nodeSlotPaths.set(paths.get(i), name); }
    if (inertIdx.length > 0) marks.inertTpl = new Set(inertIdx.map((i) => paths.get(i)));
    // UI-WEB-412: a nested root outside every fill whose element lists `ownedTags` is a place of the tag of each instance of X. It is a
    // passed-through node by the rule of the marks above, so the paths are there whenever one exists.
    for (const i of passed) {
      if (!hasDs(els[i])) continue;
      const nid = tagIdOf(els[i].attrs.get('data-ds'));
      const list = tagsOf(nid);
      if (list.length > 0) { marks.tagRoots.push({ idx: i, id: nid, path: paths.get(i), list }); marks.tagSet.set(i, list); }
    }
  }
  // UI-WEB-430, UI-WEB-431: the marks of the nested instances inside the fill of a closed slot are marks of X, told by their node and never by
  // their name, so none of them takes part in the count of a name, meets an own mark, or is a unique name (UI-WEB-335, UI-WEB-338). They stand in
  // `closed` and `closedAt`, apart from the marks above, so that a name outside a closed fill is never read as one inside it. Their elements are
  // `through` marks as well: the record stays on the node in every expansion (UI-WEB-332) and `convert` allows a difference there (UI-WEB-434).
  // UI-WEB-471: the slot of a nested instance outside every fill that is no mark of X, its name being recorded on several passed-through nodes
  // or marked on X's own markup, holds an own fill without the attribute; its marks are read as those of a closed fill (UI-WEB-472).
  const ownSlots = new Set();
  for (const i of passed) {
    const e = els[i];
    if (e.attrs.has('data-ds-slot') && closedName(e) === null && isInstance(owner[i]) && !isMark(`s:${markup.htmlTrim(e.attrs.get('data-ds-slot'))}`)) ownSlots.add(i);
  }
  if (T.includes(CLOSED) || ownSlots.size > 0) {
    const cn = closedNodes(els, owner, 0, isInstance, elementPaths(els, 0, sampleSkip(els, tplIdx)), false, tagSeg(els, tagsOf), (p) => ownSlots.has(p), (i) => (tplSlotName(els[i]) !== null ? 1 : 0));
    // Whether an explicitly closed slot lies above the element: the marks of an own fill outside every closed fill are no place that the neutral
    // form empties (UI-WEB-476).
    const underClosed = (i) => { for (let a = els[i].parent; a >= 0; a = els[a].parent) if (els[a].attrs.has('data-ds-slot') && closedName(els[a]) !== null) return true; return false; };
    // UI-WEB-493: the root of a nested instance inside an own fill that carries a `data-ds-slot` its element does not mark is a node slot of X, told by its
    // node (`place`, the node without its own tag, since an instance writes any element there) and never by its name; the node, its root included, is default
    // content and holds no mark of X (UI-WEB-190). A root that lists `data-ds-closed-slot`, or whose value is no name, is no node slot and no finding (UI-WEB-496):
    // `nodeSlotOf` tells the names. Nothing of an earlier node slot's content is a candidate, so the first root of a nest stands.
    const ownNodeEnds = [];
    if (nodeSlotOf !== null) {
      let skipTo = -1;
      for (const [i, at] of cn.cp) {
        const e = els[i];
        if (e.start < skipTo || opaque[i] || !e.attrs.has('data-ds-slot') || !hasDs(e) || owner[i] !== i || !e.closed || e.void || closedName(e) !== null || !cn.eligibleOwn(i)) continue;
        if (!nodeSlotOf(e)) continue;
        const name = markup.htmlTrim(e.attrs.get('data-ds-slot'));
        marks.ownNodes.push({ idx: i, at, place: cn.place.get(i), name });
        marks.nodeSlotOf.set(i, name);
        ownNodeEnds.push([e.start, e.end]);
        skipTo = e.end;
      }
    }
    // The elements at or below the root of such a node slot: no mark of X (a text entry or an owned attribute there is the nested node's own).
    const inOwnNode = (i) => ownNodeEnds.some(([lo, hi]) => els[i].start >= lo && els[i].start < hi);
    // UI-WEB-499: a `data-ds-slot` on a plain element (no `data-ds` of its own, an end tag, a name) inside the fill of an explicitly closed slot, at any depth,
    // is a slot of X, told by its node like the marks above (UI-WEB-500); what the sample writes inside it is its default content. The marks below it
    // are the default content's own and no marks of X, since an instance replaces the content whole and the neutral form empties it (UI-WEB-503).
    // A slot of a nested instance has the nested root as its owner with no slot element between, so it is `strict` and stays what it was.
    const tplOrder = new Map();
    const plainEnds = [];
    const inPlain = (i) => plainEnds.some(([lo, hi]) => els[i].start > lo && els[i].start < hi);
    for (const [i, at] of cn.cp) {
      if (opaque[i] || (ownNodeEnds.length > 0 && inOwnNode(i))) continue;
      if (plainEnds.length > 0 && inPlain(i)) continue;
      const strict = cn.eligible(i);
      if (!strict && !cn.eligibleOwn(i)) continue;
      const e = els[i];
      // UI-WEB-512: an empty `template` that carries a name inside an own fill or a closed fill, at any depth, is a template slot of X, told by its node like
      // the node slot of UI-WEB-493 (`place`: no tag of its own, since an instance writes any element there). It has no content, so nothing below it is read.
      const tplName = tplSlotName(e);
      if (tplName !== null) {
        // UI-WEB-519: the template slots of one name at one place (they take no position) pair in order with the elements of the instance that carry the name.
        const same = `${cn.place.get(i)}#${tplName}`;
        const k = tplOrder.get(same) || 0;
        tplOrder.set(same, k + 1);
        marks.ownNodes.push({ idx: i, at, place: `${same}#${k}`, name: tplName, tpl: true });
        marks.tplNames.add(tplName);
        marks.nodeSlotOf.set(i, tplName);
        marks.tplSlots.add(i);
        continue;
      }
      if (!strict && !hasDs(e) && !isTpl(e) && e.attrs.has('data-ds-slot') && closedName(e) === null && e.closed && !e.void && underClosed(i)) {
        const name = markup.htmlTrim(e.attrs.get('data-ds-slot'));
        if (NAME_RE.test(name)) {
          marks.closed.push({ idx: i, at, entries: [], slot: name, owned: null, plain: true });
          marks.plainSlots.set(i, name);
          plainEnds.push([e.start, e.end]);
        }
      }
      if (!strict || !underClosed(i)) {
        // UI-WEB-472: a text entry or an owned attribute of a node that the nested instance owns inside an own fill; an entry that is no entry
        // (UI-WEB-174, UI-WEB-336) and a name that its element refuses (UI-WEB-456) are no mark, and no finding.
        const entries = [];
        if (e.attrs.has('data-ds-text')) {
          for (const entry of new Set(tokens(e.attrs.get('data-ds-text')))) {
            const k = entry.indexOf('@');
            const nm = k < 0 ? entry : entry.slice(0, k);
            if (!NAME_RE.test(nm) || (k >= 0 && !ATTRS.has(entry.slice(k + 1)))) continue;
            const inline = k < 0 && markup.inlineName(e) === entry;
            if (k < 0 && (!e.closed || e.void || e.attrs.has('data-ds-slot') || (!inline && T.slice(e.tagEnd, e.closeStart).includes('<')))) continue;
            const bad = inline ? inlineError(els, i, entry) : null;
            if (bad !== null) return { error: bad };
            entries.push(entry);
          }
        }
        let owned = null;
        if (e.attrs.has('data-ds-attr')) {
          const list = [...new Set(tokens(e.attrs.get('data-ds-attr')))];
          const names = nestedOf === null ? list : nestedPlaceNames(list, hasDs(e), nestedOf(tagIdOf(els[owner[i]].attrs.get('data-ds'))));
          if (names.length > 0) owned = names;
        }
        if (entries.length === 0 && owned === null) continue;
        // `listed`: the record as written, whole. A name that the element refuses is no mark but stays in the record (UI-WEB-472, UI-WEB-474).
        const node = { idx: i, at, entries, slot: null, owned, listed: owned === null ? undefined : tokens(e.attrs.get('data-ds-attr')), outsideClosed: !underClosed(i) };
        marks.closed.push(node);
        marks.closedAt.set(i, node);
        marks.through.add(i);
        continue;
      }
      // UI-WEB-448: a nested root inside a closed fill whose element lists `ownedTags` is a place of the tag of each instance of X, told by its
      // node like the marks there. `tagSet` serves `convert` (UI-WEB-451); the neutral form reads `tagRoots` only (UI-WEB-452).
      if (hasDs(e)) {
        const nid = tagIdOf(e.attrs.get('data-ds'));
        const tl = tagsOf(nid);
        if (tl.length > 0) { marks.closedTags.push({ idx: i, at, id: nid, list: tl }); marks.tagSet.set(i, tl); }
      }
      const entries = e.attrs.has('data-ds-text') ? [...new Set(tokens(e.attrs.get('data-ds-text')))] : [];
      const inlineEntry = markup.inlineName(e);
      const badInline = inlineEntry !== null && e.closed && !e.void ? inlineError(els, i, inlineEntry) : null;
      if (badInline !== null) return { error: badInline };
      const slot = e.attrs.has('data-ds-slot') && closedName(e) === null && !isTpl(e) && !cn.implicit.has(i) && e.closed && !e.void ? markup.htmlTrim(e.attrs.get('data-ds-slot')) : null;
      const owned = e.attrs.has('data-ds-attr') ? [...new Set(tokens(e.attrs.get('data-ds-attr')))] : null;
      if (entries.length === 0 && slot === null && owned === null) continue;
      const node = { idx: i, at, entries, slot, owned };
      marks.closed.push(node);
      marks.closedAt.set(i, node);
      marks.through.add(i);
    }
  }
  return marks;
}

// UI-WEB-660: the reason that the default content at an inline node breaks a mark rule, or null.
function inlineError(els, i, entry) {
  const k = markup.inlineRefused(els, i);
  return k < 0 ? null : `mark rule broken: entry ${JSON.stringify(entry)} holds <${els[k].name}>, which is not phrasing content`;
}

// UI-WEB-657: the elements of `els` that carry a refused `data-ds-text-inline`, in document order: [{e, why}]. `roots` are the own elements of
// the sample the file holds, `scope` limits the judgement as in `closedRefusals`. What lies in the content of an inline text, of the sample of
// X or of a copy, is that content's own and is not judged. One pass, parents first.
function inlineRefusals(els, owner, roots, scope = null) {
  const rootAt = new Set(roots.map((r) => r.index));
  const opaque = new Array(els.length).fill(false);
  const out = [];
  for (const e of els) {
    const p = e.parent;
    if (p >= 0) {
      const a = els[p];
      const o = owner[p];
      opaque[e.index] = opaque[p] || (rootAt.has(o) ? a.attrs.has(markup.INLINE)
        : o >= 0 && els[o].attrs.has('data-ds-state') && tokens(a.attrs.get('data-ds-text') || '').some((x) => !x.includes('@')));
    }
    if (!e.attrs.has(markup.INLINE) || opaque[e.index]) continue;
    if (scope !== null && (e.start < scope.start || e.start >= (scope.end === null ? Infinity : scope.end))) continue;
    if (!rootAt.has(owner[e.index])) out.push({ e, why: 'not on the own markup of an element sample' });
    else if (markup.inlineName(e) === null) out.push({ e, why: 'no content entry of that name on the node' });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Expansion
// ---------------------------------------------------------------------------

// The expansion of the instance `inst` (read from `text`) of the resolved sample `src` (UI-WEB-177, UI-WEB-178): {findings} with the
// findings of the instance itself ([{code, arg}]), or {text}. `fillTexts` (name -> markup) replaces the fills as written; null takes
// them as written. `ownedP` and `ownedX` are the classes the parent and the element own (UI-WEB-186). `nodeFillMarks(f)` tells whether the element of the
// fill `f` of a node slot is an instance whose own sample marks the name of the slot (UI-WEB-491).
function expand(src, inst, text, ownedP, ownedX, fillTexts, nodeFillMarks = null, keepInline = false) {
  const { T, els, marks } = src;
  inst.tplNames = marks.tplNames;
  inst.tplTop = marks.tplTop;
  if (marks.tplNames.size > 0 || marks.tplTop.size > 0) inst.repath();
  if (marks.inlinePaths.size > 0) inst.dropInline(marks.inlinePaths);
  // The value of a content text that holds markup (`held`), where the node `idx` of the sample lets it (UI-WEB-656): the content as the instance
  // holds it, with the instances in it refreshed (UI-WEB-661). null where the node holds text only; undefined when the content is refused as no
  // phrasing content (UI-WEB-660), its finding added.
  const inlineValue = (idx, entry, held, add) => {
    if (held === undefined || held.markup === undefined || markup.inlineName(els[idx]) !== entry) return null;
    const k = markup.inlineRefused(inst.fileEls, held.idx);
    if (k >= 0) { add('EMBED-INLINE-CONTENT', `${entry} ${inst.fileEls[k].name}`); return undefined; }
    const fresh = fillTexts === null ? undefined : fillTexts.get(`t:${held.lo}`);
    return fresh === undefined ? held.markup : fresh;
  };
  const findings = [];
  const seen = new Set();
  // `markupLost`: the record holds markup that its node may not hold, which a rewrite around this instance would lose.
  const add = (code, arg, markupLost = false) => { if (!seen.has(`${code} ${arg}`)) { seen.add(`${code} ${arg}`); findings.push({ code, arg, markupLost }); } };

  // A record on a node of a nested root is the instance's override of X only where the sample of X marks that very node under that name
  // (UI-WEB-331, UI-WEB-335, UI-WEB-338): one in the content of a slot of a nested instance is a fill's, and one at a node that the sample
  // records without marking it is the nested instance's own, in both cases no finding (UI-WEB-339); one at a place the sample does not
  // record is a finding as ever. Returns 'mark', 'skip' or 'none'.
  const pathOfMark = (idx) => (marks.paths === null ? undefined : marks.paths.get(idx));
  const passedKind = (x, idx) => {
    if (x.at === null) return 'mark';
    if (marks.fillPaths.some((p) => x.path.startsWith(`${p}.`))) return 'skip';
    if (idx !== undefined && pathOfMark(idx) === x.path) return 'mark';
    return marks.recordPaths.has(x.path) || marks.fillPaths.includes(x.path) ? 'skip' : 'none';
  };

  // Fills: a slot the sample marks, filled once.
  const filled = new Map();
  // UI-WEB-399: the slot records of the instance that carry `data-ds-closed-slot`, {name, idx: the element of the sample}. The attribute
  // is the statement of the sample of an outer element at that node, so the expansion writes it back after the record where the sample
  // lacks it: a nested instance kept by `refresh` would lose it otherwise. A record that is no mark of the sample (a nested instance's own,
  // UI-WEB-339) is found by its path.
  const closedCarry = [];
  let byPath = null;
  const elementAt = (p) => {
    if (byPath === null) { byPath = new Map(); if (marks.paths !== null) for (const [i, pp] of marks.paths) byPath.set(pp, i); }
    return byPath.get(p);
  };
  // UI-WEB-486: the fill of a node slot is the element of the instance at the place of the nested node that carries the name of the slot, one element
  // as the instance has it. A record at that place under another name, or one that has no end tag to cut, fills nothing and is no slot.
  const nodeFilled = new Map();
  const nodeAt = new Map();
  for (const [name, i] of marks.nodeSlots) nodeAt.set(pathOfMark(i), name);
  // UI-WEB-487: the nested node of a node slot is default content, no place of X: a record of the instance at or below it that the sample does not hold at
  // the same node (a record of the nested instance there, which the expansion keeps) names nothing and is a finding, unless the node is filled and the
  // record is the fill's own.
  const inNode = (p) => { for (const np of nodeAt.keys()) if (p === np || p.startsWith(`${np}.`)) return true; return false; };
  const heldBySample = (p, attr, value) => { const at = elementAt(p); return at !== undefined && els[at].attrs.has(attr) && tokens(els[at].attrs.get(attr)).includes(value); };
  // UI-WEB-494: the fill of a node slot inside an own fill is the element of the instance at the place of the nested node, found by that place and no
  // name alone (the content of the own fill is no fill of the instance, so `inst.fills` never holds it). An element there that carries another name, or
  // none, fills nothing: the default node is written over it (UI-WEB-487).
  const ownFilled = new Map();
  if (marks.ownNodes.length > 0) {
    const places = inst.nodePlaces();
    for (const n of marks.ownNodes) {
      const f = places.get(n.place);
      if (f === undefined) continue;
      // UI-WEB-528: a `data-ds-fill` at the place of a node slot under another name names no slot of that place.
      if (f.name !== n.name) { if (f.rec === 'fill' && n.tpl !== true) add('EMBED-NO-SLOT', f.name); continue; }
      // UI-WEB-526: the fill recorded by `data-ds-fill` is no clash with the record of the element's own sample.
      if (f.rec !== 'fill' && nodeFillMarks !== null && nodeFillMarks(f)) add('EMBED-NO-SLOT', f.name);
      else ownFilled.set(n.idx, f);
    }
  }
  // UI-WEB-528: a `data-ds-fill` at the node of a slot of a closed fill (a plain slot, UI-WEB-499, or the slot of a nested instance) with the name of that slot is
  // no fill: such a slot is filled by `data-ds-slot` only.
  if (marks.closed.length > 0) {
    const rec = inst.closedRec();
    for (const cm of marks.closed) {
      const r = rec.get(cm.at);
      if (cm.slot !== null && r !== undefined && r.fill === cm.slot) add('EMBED-NO-SLOT', cm.slot);
    }
  }
  // UI-WEB-535: a `data-ds-fill` with the name of a node or template slot at no place of that slot records nothing: it is drift, and the expansion drops it.
  const stray = [];
  for (const f of inst.fills) {
    // UI-WEB-523: a `template` that the sample holds with a `data-ds-slot` that marks nothing is written into every instance as the sample has it, so the
    // element of the instance at its place is that markup and no fill.
    if (f.rec === 'fill') {
      // UI-WEB-525, UI-WEB-528: the record names the node slot or the template slot at the place of the element, and one slot is recorded once.
      const nodeName = nodeAt.get(inst.pathOf(f.idx));
      if (nodeName === f.name && !nodeFilled.has(nodeName)) nodeFilled.set(nodeName, f);
      else if (nodeName !== f.name && [...nodeAt.values()].includes(f.name)) stray.push(f.name);
      else add('EMBED-NO-SLOT', f.name);
      continue;
    }
    // UI-WEB-526: on an element that carries `data-ds-fill` the `data-ds-slot` is the record of the element's own sample, unless it is the fill by `data-ds-slot`
    // of the same slot as well (UI-WEB-527), which records the slot twice.
    if (f.alsoFill && !(nodeAt.get(inst.pathOf(f.idx)) === f.name && !(nodeFillMarks !== null && nodeFillMarks(f)))) continue;
    if (marks.inertTpl !== null && f.tag === 'template' && f.at === null && f.idx !== undefined && marks.inertTpl.has(inst.pathOf(f.idx))) continue;
    if (nodeAt.size > 0 && f.idx !== undefined) {
      const nodeName = nodeAt.get(inst.pathOf(f.idx));
      if (nodeName !== undefined) {
        if (nodeName !== f.name || nodeFilled.has(nodeName) || (nodeFillMarks !== null && nodeFillMarks(f))) add('EMBED-NO-SLOT', f.name);
        else nodeFilled.set(nodeName, f);
        continue;
      }
    }
    const idx = marks.slots.get(f.name);
    const kind = passedKind(f, idx);
    if (kind === 'skip') {
      if (f.at !== null && f.path !== undefined && inNode(f.path) && !heldBySample(f.path, 'data-ds-slot', f.name)) add('EMBED-NO-SLOT', f.name);
      if ((f.closed || f.open) && f.at !== null && (marks.recordPaths.has(f.path) || marks.fillPaths.includes(f.path))) {
        const at = elementAt(f.path);
        if (at !== undefined) closedCarry.push({ name: f.name, idx: at, attr: f.open ? OPEN : CLOSED });
      }
      continue;
    }
    if (kind === 'none') { add('EMBED-NO-SLOT', f.name); continue; }
    if (idx === undefined || !f.ok || filled.has(f.name)) { add('EMBED-NO-SLOT', f.name); continue; }
    filled.set(f.name, { fill: f, idx });
    if (f.closed || f.open) closedCarry.push({ name: f.name, idx, attr: f.open ? OPEN : CLOSED });
  }
  // UI-WEB-528: but a slot recorded twice, a stray record beside the fill or a second stray one, is refused.
  for (const [i, name] of stray.entries()) if (nodeFilled.has(name) || stray.indexOf(name) !== i) add('EMBED-NO-SLOT', name);
  // The content of a filled slot replaces its default content, so a place inside it is no place of the instance.
  const ranges = [...filled.values()].map(({ idx }) => ({ idx, lo: els[idx].tagEnd, hi: els[idx].closeStart }));
  const covered = (start, except) => ranges.some((r) => r.idx !== except && start >= r.lo && start < r.hi);
  for (const [name, { idx }] of filled) if (covered(els[idx].start, idx)) add('EMBED-NO-SLOT', name);

  const filledPaths = new Set([...nodeFilled.values()].map((f) => inst.pathOf(f.idx)));
  // Overrides: an entry the sample marks, once, at a place that exists in the instance, and a value in the instance.
  const overridden = new Map();
  for (const ov of inst.overrides) {
    const target = marks.texts.get(ov.entry);
    const kind = passedKind(ov, target === undefined ? undefined : target.idx);
    if (kind === 'skip') {
      if (ov.at !== null && inNode(ov.path) && !filledPaths.has(ov.path) && !heldBySample(ov.path, 'data-ds-text', ov.entry)) add('EMBED-NO-TARGET', ov.entry);
      continue;
    }
    if (kind === 'none') { add('EMBED-NO-TARGET', ov.entry, ov.markup !== undefined); continue; }
    let value = ov.value;
    if (value === null && target !== undefined) value = inlineValue(target.idx, ov.entry, ov, add);
    // A refused element has its own finding and no second one.
    if (value === undefined) continue;
    if (target === undefined || value === null || overridden.has(ov.entry) || covered(els[target.idx].start, -1)) { add('EMBED-NO-TARGET', ov.entry, ov.markup !== undefined); continue; }
    overridden.set(ov.entry, value);
  }
  // The same at the marks inside a closed fill, where a record that is no value leaves the default in place.
  const closedValues = new Map();
  if (marks.hasInline) {
    for (const cm of marks.closed) {
      if (covered(els[cm.idx].start, -1)) continue;
      const rec = inst.closedRec().get(cm.at);
      if (rec === undefined) continue;
      for (const entry of cm.entries) {
        const value = inlineValue(cm.idx, entry, rec.markup.get(entry), add);
        if (value !== null && value !== undefined) closedValues.set(`${cm.idx} ${entry}`, value);
      }
    }
  }

  // Owned attributes (UI-WEB-251, UI-WEB-253): a listed name stands on the element of the sample at the same path, which declares it,
  // and the element of the instance writes the attribute. Anything else is a name that nothing in the sample owns any more.
  const carried = new Map(); // sample element -> name -> the attribute as the instance writes it
  for (const o of inst.owned) {
    const idx = marks.ownedByPath.get(o.path);
    let decl = idx === undefined ? undefined : marks.owned.get(idx);
    // The record of a node below a nested root: the node of the sample at the same place, the same element, outside every fill, is its place; any
    // other node stands in no relation to the sample and its record stays the nested instance's own, as does a name that the sample records there
    // and UI-WEB-453 makes no place (UI-WEB-456). A name the sample does not record on that node is EMBED-NO-TARGET (UI-WEB-454).
    let recorded = null;
    if (o.nested && inNode(o.path)) {
      if (!filledPaths.has(o.path)) for (const n of o.names) if (!heldBySample(o.path, 'data-ds-attr', n)) add('EMBED-NO-TARGET', n);
      continue;
    }
    if (o.nested) {
      const at = elementAt(o.path);
      if (at === undefined || !marks.passedNodes.has(at) || covered(els[at].start, -1)) continue;
      const se = els[at];
      if ((hasDs(se) ? tagIdOf(se.attrs.get('data-ds')) : null) !== o.ds || (o.ds === null && se.name !== o.tag)) continue;
      recorded = se.attrs.has('data-ds-attr') ? tokens(se.attrs.get('data-ds-attr')) : [];
      if (decl === undefined || !marks.nestedOwned.has(idx)) decl = [];
    }
    const mine = new Map();
    for (const n of o.names) {
      if (o.nested && !decl.includes(n)) { if (!recorded.includes(n)) add('EMBED-NO-TARGET', n); continue; }
      const written = o.texts.get(n);
      if (decl === undefined || !decl.includes(n) || written === null || mine.has(n) || covered(els[idx].start, -1)) { add('EMBED-NO-TARGET', n); continue; }
      mine.set(n, written);
      // UI-WEB-383: a listed `style` that the sample declares carries a value the list of the element admits, else the instance is left untouched.
      // A nested root is judged against the list of its own element (UI-WEB-453).
      const props = o.nested ? marks.nestedProps.get(idx) : src.marks.styleProps;
      if (n === 'style' && props !== undefined && props !== null && o.style !== null) {
        const bad = styleRefusal(o.style, props);
        if (bad !== null) add('EMBED-STYLE-REFUSED', styleEntry(bad));
      }
    }
    if (mine.size > 0) carried.set(idx, mine);
  }

  // Classes (UI-WEB-179, UI-WEB-187).
  for (const c of inst.classes) if (!(ownedP.has(c) && !ownedX.has(c))) add('EMBED-FOREIGN-CLASS', c);
  const accounted = new Set([...src.rootClasses, ...inst.classes]);
  for (const c of inst.rootClasses) if (!accounted.has(c)) add('EMBED-STRAY-CLASS', c);

  // Owned root tags (UI-WEB-407, UI-WEB-412): the root of X when its own spec lists tags, and each nested root outside every fill whose element
  // does. The tag of the instance at the same place stands, the end tag as written, and no record is read or written (UI-WEB-413). A tag outside
  // the list is refused; so is a void tag where the sample has an end tag and the other way round, since the tag would then write markup that
  // no end tag closes (the list is the Designer's, the tool never guesses). `node` is the element of the file for a nested root, null for the root.
  const tagEdits = [];
  const placeTag = (e, list, mine, node) => {
    if (!list.includes(mine.name) || mine.void !== (e.void === true)) { findings.push({ code: 'EMBED-TAG-REFUSED', node, arg: `${mine.name} ${list.join(',')}` }); return; }
    if (mine.name !== startName(T, e)) tagEdits.push({ start: e.start + 1, end: markup.nameEnd(T, e), insert: mine.name });
    const span = endNameSpan(T, e);
    if (span !== null && mine.end !== null && mine.end !== T.slice(span.start, span.end)) tagEdits.push({ start: span.start, end: span.end, insert: mine.end });
  };
  if (marks.rootTags.length > 0 && inst.rootTag !== undefined) placeTag(els[0], marks.rootTags, inst.rootTag, null);
  if (marks.tagRoots.length > 0 && inst.tags !== undefined) {
    const byPath = new Map(inst.tags.map((t) => [t.path, t]));
    for (const t of marks.tagRoots) {
      // The content of a slot that the instance fills is the fill's. The instance's own fill is skipped when it is read, but its slot record may stand
      // at another place than the slot of the sample, so a node of the instance at this path may still carry a tag: it is no place then.
      if (covered(els[t.idx].start, -1)) continue;
      const mine = byPath.get(t.path);
      // Another element (or none) at the place is a stale instance, no choice of a tag: the expansion writes the sample's own tag there.
      if (mine === undefined || mine.id !== t.id) continue;
      placeTag(els[t.idx], t.list, mine, mine.index);
    }
  }
  // UI-WEB-448: the nested roots inside a closed fill whose element lists tags, paired with the instance by the identity of the node; another
  // element (or none) there is a stale instance and the expansion writes the sample's own tag. The identity of the node holds the element ID
  // (`tagSeg`), so a node found here is an instance of the very element of the sample.
  if (marks.closedTags.length > 0 && inst.tags !== undefined) {
    const rec = inst.closedRec();
    for (const t of marks.closedTags) {
      if (covered(els[t.idx].start, -1)) continue;
      const mine = (rec.get(t.at) || {}).tag;
      if (mine === undefined || mine === null) continue;
      placeTag(els[t.idx], t.list, mine, mine.index);
    }
  }
  if (findings.length > 0) return { findings };

  const edits = [...tagEdits];
  let rootOwned = '';
  // The optional attributes (UI-WEB-464) that the instance carries, by element: written at the end of the start tag, after everything else
  // the expansion writes there, in the order of the entries (UI-WEB-465).
  const optional = new Map();
  const addOptional = (idx, written) => optional.set(idx, (optional.get(idx) || '') + ` ${written}`);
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
      // The record of a nested node keeps the names that are no place of X (the nested instance's own, UI-WEB-456) in the order written.
      const listed = marks.nestedOwned.has(m) ? tokens(e.attrs.get('data-ds-attr')).filter((n) => !decl.includes(n) || mine.has(n)) : names;
      const record = listed.length > 0 ? `data-ds-attr="${listed.join(' ')}"${follow}` : '';
      if (m === 0) rootOwned = record === '' ? '' : ` ${record}`;
      else {
        const markSpan = spanOf(e, 'data-ds-attr');
        edits.push(record === '' ? removal(T, e, markSpan) : { start: markSpan.start, end: markSpan.end, insert: record });
      }
    }
    const entries = marks.entriesOf.get(m) || [];
    // The record of a passed-through node stays in every expansion: the nested instance there needs it as its own (UI-WEB-332).
    if (m !== 0 && !marks.through.has(m)) {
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
        if (s === undefined) addOptional(m, overridden.get(entry));
        else edits.push({ start: s.start, end: s.end, insert: overridden.get(entry) });
      }
    }
    const slotName = marks.slotOf.get(m);
    if (slotName !== undefined && filled.has(slotName)) {
      const f = filled.get(slotName).fill;
      edits.push({ start: e.tagEnd, end: e.closeStart, insert: fillTexts === null ? text.slice(f.lo, f.hi) : fillTexts.get(slotName) });
    }
  }

  // UI-WEB-487: the node of a node slot is replaced whole by the fill, or written as the default without the record of the slot.
  for (const [name, idx] of marks.nodeSlots) {
    if (covered(els[idx].start, -1)) continue;
    const e = els[idx];
    if (nodeFilled.has(name)) {
      const f = nodeFilled.get(name);
      edits.push({ start: e.start, end: e.end, insert: fillTexts === null ? text.slice(f.es, f.ee) : fillTexts.get(`n:${name}`) });
    } else if (marks.tplSlots.has(idx)) {
      // UI-WEB-514: a template slot that nothing fills is written as nothing, with the whitespace before it.
      edits.push(tplRemoval(T, e));
    } else {
      const ss = spanOf(e, 'data-ds-slot');
      if (ss !== undefined) edits.push(removal(T, e, ss));
    }
  }

  // UI-WEB-494: the node of a node slot inside an own fill is replaced whole by the element of the instance at its place, or written as the default
  // without the record of the slot.
  for (const n of marks.ownNodes) {
    const e = els[n.idx];
    if (covered(e.start, -1)) continue;
    const f = ownFilled.get(n.idx);
    if (f !== undefined) {
      edits.push({ start: e.start, end: e.end, insert: fillTexts === null ? text.slice(f.es, f.ee) : fillTexts.get(`o:${n.place}`) });
    } else if (n.tpl === true) {
      edits.push(tplRemoval(T, e));
    } else {
      const ss = spanOf(e, 'data-ds-slot');
      if (ss !== undefined) edits.push(removal(T, e, ss));
    }
  }

  for (const c of closedCarry) {
    if (c.idx === 0 || covered(els[c.idx].start, -1)) continue;
    const e = els[c.idx];
    const ss = spanOf(e, 'data-ds-slot');
    // The record is kept in place wherever the instance fills the slot, and the attribute follows it; a sample that holds it already needs no second one.
    if (ss !== undefined && spanOf(e, c.attr) === undefined) edits.push({ start: ss.end, end: ss.end, insert: ` ${c.attr}="${c.name}"` });
  }

  // UI-WEB-432, UI-WEB-436: the marks inside a closed fill. The fill is written as the sample holds it (the default of every mark), and the value
  // of the instance stands at a mark only where the instance holds a record of the same kind and name at the node of the same identity
  // (UI-WEB-431); the record stays on the node as the sample has it (UI-WEB-332). A node the instance lacks, or a record it lacks or holds
  // under another name, pairs nothing, so the default stands and the value is gone at the rewrite: a value is never moved to another mark.
  const closedRec = marks.closed.length > 0 ? inst.closedRec() : null;
  for (const cm of marks.closed) {
    const e = els[cm.idx];
    if (covered(e.start, -1)) continue;
    const rec = closedRec.get(cm.at);
    // UI-WEB-501, UI-WEB-502: a plain slot is the record of X alone, so the element keeps it only where the instance fills the node (its record of the same
    // name at the node of the same identity, UI-WEB-431) and writes the fill in place of the default content; any other instance gets the default content and
    // no record, as every mark that is neither overridden nor filled (UI-WEB-177). The marks below it are none of X's (UI-WEB-503).
    if (cm.plain === true) {
      if (rec !== undefined && rec.slot !== null && rec.slot.name === cm.slot && rec.slot.ok) {
        const fill = fillTexts === null ? undefined : fillTexts.get(`s:${cm.slot}@${cm.at}`);
        edits.push({ start: e.tagEnd, end: e.closeStart, insert: fill === undefined ? text.slice(rec.slot.lo, rec.slot.hi) : fill });
      } else {
        const ss = spanOf(e, 'data-ds-slot');
        if (ss !== undefined) edits.push(removal(T, e, ss));
      }
      continue;
    }
    if (rec === undefined) continue;
    for (const entry of cm.entries) {
      const inlined = closedValues.get(`${cm.idx} ${entry}`);
      const v = inlined !== undefined ? inlined : rec.texts.get(entry);
      if (v === undefined || v === null) continue;
      const at = entry.indexOf('@');
      if (at < 0) {
        if (e.closed && !e.void) edits.push({ start: e.tagEnd, end: e.closeStart, insert: v });
      } else {
        const s = spanOf(e, entry.slice(at + 1));
        if (s === undefined) addOptional(cm.idx, v);
        else edits.push({ start: s.start, end: s.end, insert: v });
      }
    }
    if (cm.slot !== null && rec.slot !== null && rec.slot.name === cm.slot && rec.slot.ok) {
      const fill = fillTexts === null ? undefined : fillTexts.get(`s:${cm.slot}@${cm.at}`);
      edits.push({ start: e.tagEnd, end: e.closeStart, insert: fill === undefined ? text.slice(rec.slot.lo, rec.slot.hi) : fill });
    }
    if (cm.owned !== null) {
      // The instance's own attribute at the node, or its absence once the node is paired (UI-WEB-332): the sample's value of an owned
      // attribute is no default (UI-WEB-251).
      const mine = new Map();
      for (const n of cm.owned) { const w = rec.attrs.get(n); if (w !== undefined && w !== null) mine.set(n, w); }
      for (const n of cm.owned) {
        const s = spanOf(e, n);
        if (s !== undefined) edits.push(mine.has(n) ? { start: s.start, end: s.end, insert: mine.get(n) } : removal(T, e, s));
      }
      // The names that are no mark of an own fill stay in the record as the sample writes it, in the order written.
      const names = cm.listed === undefined ? cm.owned.filter((n) => mine.has(n)) : cm.listed.filter((n) => !cm.owned.includes(n) || mine.has(n));
      const markSpan = spanOf(e, 'data-ds-attr');
      edits.push(names.length === 0 ? removal(T, e, markSpan) : { start: markSpan.start, end: markSpan.end, insert: `data-ds-attr="${names.join(' ')}"` });
    }
  }

  // The start tag of the root (UI-WEB-178): the attributes of the sample in order, the marks of the sample dropped, the parent
  // classes on the class, then the records of the instance in a fixed order after the last kept attribute.
  const parentClasses = inst.classes.join(' ');
  const re = rootEdits(T, els[0], parentClasses, keepInline);
  edits.push(...re.edits);
  let tail = re.classTail;
  tail += ` data-ds-state="${inst.record}"`;
  if (parentClasses !== '') tail += ` data-ds-class="${parentClasses}"`;
  const rootEntries = (marks.entriesOf.get(0) || []).filter((x) => overridden.has(x));
  if (rootEntries.length > 0) tail += ` data-ds-text="${rootEntries.join(' ')}"`;
  const rootSlot = marks.slotOf.get(0);
  if (rootSlot !== undefined && filled.has(rootSlot)) tail += ` data-ds-slot="${rootSlot}"`;
  // UI-WEB-529, UI-WEB-178: the fill record of the instance that stands at the place of a node slot or a template slot, after `data-ds-slot` and before
  // `data-ds-closed-slot`.
  if (inst.fillRecord !== undefined) tail += ` ${FILL}="${inst.fillRecord}"`;
  if (rootSlot !== undefined && filled.has(rootSlot)) for (const c of closedCarry) if (c.idx === 0) tail += ` ${c.attr}="${rootSlot}"`;
  // UI-WEB-486: the root of an instance that stands in the place of a node slot, or is the nested node of one, keeps the record of the slot there.
  if (inst.nodeRecord !== undefined) tail += ` data-ds-slot="${inst.nodeRecord}"`;
  tail += rootOwned;
  if (optional.has(0)) tail += optional.get(0);
  edits.push({ start: re.point, end: re.point, insert: tail });
  // An element other than the root takes its optional attributes after the last attribute of its start tag in the sample: every edit of an
  // attribute there ends at or before that offset, so the text lands after whatever those edits write.
  for (const [idx, written] of optional) {
    if (idx === 0) continue;
    const e = els[idx];
    const point = e.spans.reduce((hi, s) => Math.max(hi, s.end), nameEnd(T, e));
    edits.push({ start: point, end: point, insert: written });
  }
  // UI-WEB-658: the attribute of the sample leaves every expansion that is written, where nothing else replaces its element already.
  if (!keepInline && marks.hasInline) {
    const taken = outermost(edits.filter((x) => x.end > x.start));
    els.forEach((e, i) => {
      if (i === 0 || marks.opaque[i] || !e.attrs.has(markup.INLINE)) return;
      const s = spanOf(e, markup.INLINE);
      if (!inside(taken, s.start)) edits.push(removal(T, e, s));
    });
  }
  return { text: markup.applyEdits(T, edits) };
}

// The edits of `edits` that lie in no other one: an edit inside a range that another one empties or removes takes no part (UI-WEB-612), and of
// two edits of one range one stays. Elements nest properly, so two ranges never overlap in part (`applyEdits` refuses that). Sorted by offset.
function outermost(edits) {
  const out = [];
  let end = 0;
  for (const e of [...edits].sort((x, y) => x.start - y.start || y.end - x.end)) {
    if (e.start < end && e.end <= end) continue;
    out.push(e);
    end = e.end;
  }
  return out;
}

// Whether the offset `at` lies in a range of the sorted, disjoint `ranges`.
function inside(ranges, at) {
  let lo = 0;
  let hi = ranges.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ranges[mid].end <= at) lo = mid + 1; else hi = mid;
  }
  return lo < ranges.length && ranges[lo].start <= at;
}

// The neutral form of a resolved state sample `src` (UI-WEB-391): its markup with every place an instance of the element owns emptied
// and every mark and everything else as written. The places are read from the very marks the expansion uses (readMarks): the text and
// slot marks, passed-through ones included, and the attributes declared owned, so an owned attribute of any kind (`style` among them)
// is emptied here at its own place, with no second notion of what an instance owns.
//
// The owned attributes are compared for a PAIR of samples, not by one form per sample: an attribute that only one of the two writes is
// removed from it, one that both write is emptied where it stands (UI-WEB-396, UI-WEB-609). No form of one sample can do that, because the
// relation is not transitive: a sample with no owned attribute is indistinct both from one that writes `a b` and from one that writes `b a`,
// which are distinct from each other. So the result is the form given the other sample: `places` lists, element by element in document
// order, the owned attributes this sample writes, and `form(keeps)` is the text with those that `keeps(k, name)` accepts for element `k`.
function neutralForm(src) {
  const { T, els, marks } = src;
  const edits = [];
  // UI-WEB-416: an owned root tag is an owned place, so the name of the start and the end tag is emptied at the root and at each nested root.
  const emptyTag = (e) => {
    edits.push({ start: e.start + 1, end: markup.nameEnd(T, e), insert: '' });
    const span = endNameSpan(T, e);
    if (span !== null) edits.push({ start: span.start, end: span.end, insert: '' });
  };
  if (marks.rootTags.length > 0) emptyTag(els[0]);
  for (const t of marks.tagRoots) emptyTag(els[t.idx]);
  for (const [entry, { idx }] of marks.texts) {
    const e = els[idx];
    const at = entry.indexOf('@');
    if (at < 0) edits.push({ start: e.tagEnd, end: e.closeStart, insert: '' });
    else {
      const s = spanOf(e, entry.slice(at + 1));
      // An optional attribute (UI-WEB-464) that the sample lacks has no place to empty: the form carries none.
      if (s !== undefined) edits.push({ start: s.start, end: s.end, insert: `${entry.slice(at + 1)}=""` });
    }
  }
  for (const idx of marks.slots.values()) {
    edits.push({ start: els[idx].tagEnd, end: els[idx].closeStart, insert: '' });
  }
  // UI-WEB-492: the whole nested node of a node slot is emptied, since an instance may replace it by an element of its own.
  // UI-WEB-520: a template slot is kept as written, it has no default content to empty.
  for (const idx of marks.nodeSlots.values()) {
    if (!marks.tplSlots.has(idx)) edits.push({ start: els[idx].start, end: els[idx].end, insert: '' });
  }
  // UI-WEB-497: the same for a node slot inside an own fill, the own fill around it kept.
  for (const n of marks.ownNodes) {
    if (n.tpl !== true) edits.push({ start: els[n.idx].start, end: els[n.idx].end, insert: '' });
  }
  // UI-WEB-433: the places of the marks inside a closed fill are emptied like any other place an instance owns, and the rest of the fill stays
  // as written; the mark itself stays as written (UI-WEB-396).
  const owned = new Map(marks.owned);
  for (const cm of marks.closed) {
    const e = els[cm.idx];
    // UI-WEB-476: a mark of an own fill outside every closed fill is kept as written, so two states that differ only there stay distinct.
    if (cm.outsideClosed === true) continue;
    for (const entry of cm.entries) {
      const at = entry.indexOf('@');
      if (at < 0) {
        if (e.closed && !e.void) edits.push({ start: e.tagEnd, end: e.closeStart, insert: '' });
      } else {
        const s = spanOf(e, entry.slice(at + 1));
        if (s !== undefined) edits.push({ start: s.start, end: s.end, insert: `${entry.slice(at + 1)}=""` });
      }
    }
    if (cm.slot !== null) edits.push({ start: e.tagEnd, end: e.closeStart, insert: '' });
    if (cm.owned !== null) owned.set(cm.idx, cm.owned);
  }
  // Two samples whose forms with none of these attributes are equal mark the same elements, so the `k`-th place of one is that of the other.
  // UI-WEB-612: a content or a node that is emptied whole takes every edit and every place inside it with it.
  const base = outermost(edits);
  const places = [...owned].filter(([idx]) => !inside(base, els[idx].start)).sort((x, y) => x[0] - y[0])
    .map(([idx, names]) => ({ e: els[idx], spans: new Map(names.map((n) => [n, spanOf(els[idx], n)]).filter(([, span]) => span !== undefined)) }));
  const form = (keeps) => {
    const all = [...base];
    places.forEach(({ e, spans }, k) => {
      for (const [n, span] of spans) all.push(keeps(k, n) ? { start: span.start, end: span.end, insert: `${n}=""` } : removal(T, e, span));
    });
    return markup.applyEdits(T, outermost(all));
  };
  return { places, form };
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

// UI-WEB-613: the sample the run is working on, {rel, id, state}, or null. A unit of work sets it and restores the former one when it ends;
// an exception leaves it where it was thrown, for the line of the exit status 3.
let working = null;
const note = (where) => { const former = working; working = where; return former; };
// Every loop over samples goes through this: each item is the unit in work while its turn lasts, and the former unit is back after the last one.
// No `finally`: an exception thrown in the body must leave the unit of that item. A body may `continue` but never `break` or `return`.
function* during(items, whereOfItem) {
  const former = working;
  for (const item of items) {
    working = whereOfItem(item);
    yield item;
  }
  working = former;
}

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
// UI-WEB-662, UI-WEB-274: what the composer of the combination pictures takes from the samples of the nested elements, the permission and no byte:
// `(T, els)`, the markup of the root of one sample file, gives {T, els} with `data-ds-text-inline` added at each node of a nested instance that its
// element lets hold phrasing markup, the elements in the same order. The same text where no node gets the permission.
function sampleResolver(root, palette) {
  return runNow({ command: 'resolve', root, palette, only: [], elements: null, release: false, dryRun: false, paths: [] });
}

async function run(o) {
  return runNow(o);
}

function runNow(o) {
  ownMarksOfInstance = null;
  working = null;
  const isCheck = o.command === 'check';
  // Every usage error is decided before a file is read or written (UI-WEB-323).
  const inScope = o.command === 'convert' ? pathScope(o.root, o.paths) : null;
  const resolving = o.command === 'resolve';
  if (!resolving) loadConfig(o.root);
  const read = resolving ? { elements: o.palette, entries: [], malformed: [] } : linkage.readPalette(o.root);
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
    listed = new Set(core.readElements(uiRoot.argPath(o.root, o.elements)));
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

  // The sample `rel` with the element and the state it shows, as far as they are known.
  const whereOf = (rel) => {
    const e = (shownBy.get(rel) || [])[0];
    const s = e === undefined ? undefined : ownStates(e).find((x) => x.sample === rel);
    return { rel, id: e === undefined ? null : e.id, state: s === undefined ? null : s.name };
  };

  // Sample files, read and scanned once. A file that is missing, not valid UTF-8 or not scannable is {error}.
  // `loaded`, `sources` and `rawSources` are replaced for the length of a trial (ui-web-embed-hints.cjs).
  let loaded = new Map();
  const parseFile = (rel, text) => {
    const els = markup.elements(text);
    // The owner of an element is its nearest `data-ds` ancestor-or-self (UI-WEB-74), computed once: parents come before children.
    const owner = new Int32Array(els.length);
    els.forEach((e, i) => { owner[i] = hasDs(e) ? i : (e.parent >= 0 ? owner[e.parent] : -1); });
    return { rel, text, els, owner };
  };
  const loadFile = (rel) => {
    if (loaded.has(rel)) return loaded.get(rel);
    const former = note(whereOf(rel));
    let r;
    try {
      const bytes = fs.readFileSync(path.join(o.root, ...rel.split('/')));
      // Strictly decoded with the BOM kept: a file that is not valid UTF-8 would not come back byte for byte.
      // Only the decoder's TypeError is a finding: any other one is an unexpected exception (UI-WEB-613).
      let text = null;
      try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch (e) { if (!(e instanceof TypeError)) throw e; }
      r = text === null ? { rel, error: true, missing: false } : parseFile(rel, text);
    } catch (e) {
      if (e.code === 'ENOENT' || e.code === 'EISDIR' || e instanceof markup.ParseError) r = { rel, error: true, missing: e.code === 'ENOENT' || e.code === 'EISDIR' };
      else throw e;
    }
    loaded.set(rel, r);
    working = former;
    return r;
  };

  // The bytes `check` reads: those of the text held in memory where the file is loaded, so that the result of `convert` is judged unwritten.
  const bytesOf = (rel) => {
    const held = loaded.get(rel);
    return held !== undefined && !held.error ? Buffer.from(held.text, 'utf8') : fs.readFileSync(path.join(o.root, ...rel.split('/')));
  };
  // The files a probe of `convert` judges (null: every file), and whether a drift of a lower version fails (`--release`).
  let probed = null;
  let release = o.release;
  const isJudged = (rel) => probed === null || probed.has(rel);

  // Whether any sample file holds `data-ds-text-inline`: where none does, nothing here differs from a run without the attribute (UI-WEB-664).
  let inlineSeen;
  const anyInline = () => {
    if (inlineSeen === undefined) {
      const rels = new Set(shownBy.keys());
      for (const element of palette.values()) for (const st of element.states) if (typeof st.sample === 'string') rels.add(st.sample);
      inlineSeen = [...rels].some((rel) => {
        try { return bytesOf(rel).includes(markup.INLINE); } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'EISDIR') throw e; return false; }
      });
    }
    return inlineSeen;
  };

  const readSheets = sheetReader(o.root, palette);
  const tagsOf = (id) => ownedTagsOf(palette, id);
  // Whether any element lists `ownedTags`: where none does, no instance reads a tag and nothing below costs anything (UI-WEB-417).
  const anyTags = [...palette.values()].some((el) => Array.isArray(el.ownedTags) && el.ownedTags.length > 0);
  // UI-WEB-453: the names a nested element may not own are judged against its own stylesheets; an element the palette lacks has no place.
  const nestedOf = (nid) => (palette.has(nid) ? { blocked: readSheets(nid), props: customPropertiesOf(palette, nid) } : null);
  // UI-WEB-485: the samples that an instance of `id` naming `names` reads, in the order of its composition (UI-WEB-220): the base state and the
  // others, or the one state; null when an instance of that element is no instance to read (an unknown element, an undeclared or repeated state). An element
  // with no base that is named with several states lists no base sample: the read of it is no source, which makes the answer no node slot.
  const consulted = (id, names) => {
    const element = palette.get(id);
    if (element === undefined || names.length === 0) return null;
    const declared = new Set(element.states.map((s) => s.name));
    if (names.some((n, i) => !declared.has(n) || names.indexOf(n) !== i)) return null;
    const ordered = element.states.map((s) => s.name).filter((n) => names.includes(n));
    const named = ordered.length === 1 ? ordered : ordered.filter((n) => n !== element.base);
    return named.length === 1 ? named : [element.base, ...named];
  };
  // UI-WEB-485: whether the `data-ds-slot` on the root `e` of a nested instance is a node slot: the sample of its element marks no slot of that name
  // in any state it names. A nested element that is no source is no judge: the instance has its own finding and the record keeps its old meaning.
  const nodeSlotOf = (e, stack) => {
    const name = markup.htmlTrim(e.attrs.get('data-ds-slot'));
    if (!NAME_RE.test(name)) return false;
    const id = tagIdOf(e.attrs.get('data-ds'));
    const list = consulted(id, tokens(e.attrs.get('data-ds-state') || ''));
    if (list === null) return false;
    for (const n of list) {
      const src = resolveSample(id, n, stack);
      if (src.fail !== undefined || src.marks.slots.has(name) || src.marks.nodeSlots.has(name)) return false;
    }
    return true;
  };
  const readMarksOf = (T, els, id, stack = []) => readMarks(T, els, readSheets, id, customPropertiesOf(palette, id), tagsOf, nestedOf, (e) => nodeSlotOf(e, stack), ownedAttributesOf(palette, id));
  // UI-WEB-606: one judgement per element of the palette, kept for the run.
  const refusals = new Map();
  const refusalOf = (id) => {
    if (!refusals.has(id)) refusals.set(id, listedRefusal(palette, id, readSheets));
    return refusals.get(id);
  };

  // UI-WEB-186: the classes an entity owns, for the parent-class rule.
  const scans = new Map();
  const scanOf = (rel) => {
    if (!scans.has(rel)) {
      const f = loadFile(rel);
      let s = null;
      if (!f.error) {
        const former = note(whereOf(rel));
        try { s = scanSample(f.text); } catch (e) { if (!(e instanceof markup.ParseError)) throw e; }
        working = former;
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
      for (const s of during(el.ownStates, (st) => ({ rel: st.sample || null, id: cur, state: st.name }))) {
        if (s.noVisual) continue;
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
    for (const s of during(ownStates(e), (st) => (typeof st.sample === 'string' ? whereOf(st.sample) : null))) {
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
      for (const s of during(el.ownStates, (st) => ({ rel: st.sample || null, id, state: st.name }))) {
        if (s.noVisual) continue;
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
  let sources = new Map();
  // UI-WEB-490: the node slots of the sample of `R` in the file `f` as written that are refused, in document order: [{e, name, why}]. A node slot is the
  // root of an instance at the top of the sample (no `data-ds` between it and `R`) that carries a `data-ds-slot` its element does not mark. It is refused
  // when its name is already a slot of the element (a slot of the own markup, a record that passes through another nested root, an earlier node slot) or
  // when its root carries `data-ds-closed-slot`; the name comes first when both hold.
  function nodeSlotRefusals(f, R, stack) {
    const { els, owner } = f;
    const end = R.end === null ? Infinity : R.end;
    const slotted = [];
    for (let i = R.index; i < els.length && els[i].start < end; i++) if (els[i].attrs.has('data-ds-slot') && !markup.underInline(els, i)) slotted.push(els[i]);
    if (slotted.length === 0) return [];
    // UI-WEB-522: a template slot of the own markup counts as a node slot among the holders of a name; any other `template` holds none (UI-WEB-523).
    const isCandidate = (e) => e.index !== R.index && e.parent >= 0 && owner[e.parent] === R.index && ((tplSlotName(e) !== null && !underOwnSlot(els, owner, e.index, R.index)) || (hasDs(e) && e.closed && !e.void && nodeSlotOf(e, stack)));
    const candidates = new Set(slotted.filter(isCandidate));
    if (candidates.size === 0) return [];
    // `isFill(a)`: a slot element of an instance, whose content is a fill (a node slot root included): nothing below it passes through.
    const isFill = (a) => a !== R.index && els[a].attrs.has('data-ds-slot') && owner[a] >= 0 && owner[a] !== R.index && els[owner[a]].attrs.has('data-ds-state');
    const held = new Set();
    for (const e of slotted) {
      if (candidates.has(e) || closedName(e) !== null || isTpl(e)) continue;
      let blocked = false;
      for (let a = e.parent; a > R.index && !blocked; a = els[a].parent) blocked = isFill(a);
      if (!blocked) held.add(markup.htmlTrim(e.attrs.get('data-ds-slot')));
    }
    const out = [];
    const seen = new Set();
    for (const e of candidates) {
      const name = markup.htmlTrim(e.attrs.get('data-ds-slot'));
      const why = held.has(name) || seen.has(name) ? 'name already a slot of the element' : (e.attrs.has(CLOSED) ? 'closed slot on a node slot' : null);
      seen.add(name);
      if (why !== null) out.push({ e, name, why });
    }
    return out;
  }
  // UI-WEB-486: the node slots of the instance at `i` of the parsed file `file`, as {path -> name}; null when it has none or is no instance to read.
  const nodeSlotPathsOf = (file, i) => {
    const e = file.els[i];
    const id = tagIdOf(e.attrs.get('data-ds'));
    const list = consulted(id, tokens(e.attrs.get('data-ds-state') || ''));
    if (list === null) return null;
    const out = new Map();
    out.tpl = new Set();
    for (const n of list) {
      const src = resolveSample(id, n, []);
      if (src.fail !== undefined) return null;
      for (const [name, idx] of src.marks.nodeSlots) out.set(src.marks.paths.get(idx), name);
      for (const x of src.marks.tplTop) out.tpl.add(x);
    }
    return out.size > 0 ? out : null;
  };
  // UI-WEB-491: whether the element of the fill `f` (a record read by `readInstance`) is an instance of an element whose sample marks the name of the fill as a slot.
  const fillMarksName = (file, f) => {
    const e = file.els[f.idx];
    if (!hasDs(e) || !e.attrs.has('data-ds-state')) return false;
    return marksOwnName(e, f.name);
  };
  // The samples being read by the hook, so that a cycle of samples ends it (the answer is then no mark).
  const reading = new Set();
  const marksOwnName = (e, name) => {
    const id = tagIdOf(e.attrs.get('data-ds'));
    const list = consulted(id, tokens(e.attrs.get('data-ds-state')));
    if (list === null) return false;
    return list.some((n) => {
      const key = `${id}\0${n}`;
      if (reading.has(key)) return false;
      reading.add(key);
      try {
        const s = resolveSample(id, n, []);
        return s.fail === undefined && (s.marks.slots.has(name) || s.marks.nodeSlots.has(name));
      } finally { reading.delete(key); }
    });
  };
  ownMarksOfInstance = marksOwnName;
  // UI-WEB-486: the name of the node slot that the element `i` of `file` fills, or null: it carries `data-ds-slot` with the name of a node slot of the instance
  // that is its nearest `data-ds` ancestor, stands where the nested node of that slot stands and lies in no fill of the instance.
  const nodeFills = new WeakMap();
  // UI-WEB-494: the node slots in the own fills of the instance at `I` of the parsed file `file`, as {place -> name}, and the `placeOf` of its elements; null
  // when it has none or is no instance to read.
  const ownFills = new WeakMap();
  const ownFillsOf = (file, I) => {
    let cache = ownFills.get(file);
    if (cache === undefined) { cache = new Map(); ownFills.set(file, cache); }
    if (cache.has(I)) return cache.get(I);
    let out = null;
    const e = file.els[I];
    const id = tagIdOf(e.attrs.get('data-ds'));
    const list = consulted(id, tokens(e.attrs.get('data-ds-state') || ''));
    if (list !== null) {
      const places = new Map();
      const tplNames = new Set();
      const tplTop = new Set();
      let usable = true;
      for (const n of list) {
        const src = resolveSample(id, n, []);
        if (src.fail !== undefined) { usable = false; break; }
        for (const node of src.marks.ownNodes) places.set(node.place, node.name);
        for (const x of src.marks.tplNames) tplNames.add(x);
        for (const x of src.marks.tplTop) tplTop.add(x);
      }
      if (usable && places.size > 0) out = { places, placeOf: ownFillPlaces(file.els, file.owner, I, anyTags ? tagsOf : null, tplNames, tplTop) };
    }
    cache.set(I, out);
    return out;
  };
  // UI-WEB-152: the own element of a sample is no instance, so a state written on it has no fills to read. Reading it as one reads the sample from itself.
  const isOwnElement = (file, i) => {
    const id = tagIdOf(file.els[i].attrs.get('data-ds'));
    return (shownBy.get(file.rel) || []).some((e) => e.id === id) && file.els.findIndex((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id) === i;
  };
  // The name of the node slot of an own fill that the element `i` fills, or null: it carries `data-ds-slot` with the name of a node slot of an instance
  // that holds it in an own fill, at the place of the nested node (the nearest such instance outward wins).
  const ownFillName = (file, i, attr) => {
    const e = file.els[i];
    const written = markup.htmlTrim(e.attrs.get(attr));
    for (let a = e.parent; a >= 0;) {
      const I = file.owner[a];
      if (I < 0) return null;
      const eI = file.els[I];
      if (I !== i && hasDs(eI) && eI.attrs.has('data-ds-state') && !isOwnElement(file, I)) {
        const own = ownFillsOf(file, I);
        if (own !== null) {
          const p = own.placeOf(i);
          if (p !== undefined && own.places.get(p) === written) return written;
          // The order of the element among those that carry the name at that place pairs it with a template slot (UI-WEB-519).
          if (p !== undefined) {
            let m = 0;
            for (let j = file.els[i].parent + 1; j < i; j++) {
              const x = file.els[j];
              if (x.parent === e.parent && fillNameOf(x) === written && own.placeOf(j) === p) m++;
            }
            if (own.places.get(`${p}#${written}#${m}`) === written) return written;
          }
        }
      }
      a = eI.parent;
    }
    return null;
  };
  // `attr` is the record that is read: `data-ds-slot` (UI-WEB-486, UI-WEB-527) or `data-ds-fill` (UI-WEB-525).
  const nodeFillName = (file, i, attr) => {
    const e = file.els[i];
    if (!e.attrs.has(attr) || e.parent < 0) return null;
    const top = topFillName(file, i, attr);
    return top !== null ? top : ownFillName(file, i, attr);
  };
  // UI-WEB-525, UI-WEB-526: the record by which the element `i` of `file` fills a node slot or a template slot of the instance around it, {name, attr}, or null:
  // `data-ds-fill` first, since the `data-ds-slot` that stands beside it is the record of the element's own sample.
  const fillRecordOf = (file, i) => {
    const e = file.els[i];
    for (const attr of [FILL, 'data-ds-slot']) {
      const name = e.attrs.has(attr) ? nodeFillName(file, i, attr) : null;
      if (name !== null) return { name, attr };
    }
    return null;
  };
  // UI-WEB-527: whether the element `i` of `file` is an instance of an element whose sample marks `name` as a slot, content or node (the name is then the record of
  // that instance when it stands in `data-ds-slot`).
  const marksSlotName = (file, i, name) => fillMarksName(file, { idx: i, name });
  const topFillName = (file, i, attr) => {
    const e = file.els[i];
    const I = file.owner[e.parent];
    if (I < 0 || !hasDs(file.els[I]) || !file.els[I].attrs.has('data-ds-state') || isOwnElement(file, I)) return null;
    for (let a = e.parent; a !== I; a = file.els[a].parent) if (file.els[a].attrs.has('data-ds-slot')) return null;
    let cache = nodeFills.get(file);
    if (cache === undefined) { cache = new Map(); nodeFills.set(file, cache); }
    if (!cache.has(I)) cache.set(I, { paths: nodeSlotPathsOf(file, I), of: null });
    const slot = cache.get(I);
    if (slot.paths === null) return null;
    if (slot.of === null) slot.of = elementPaths(file.els, I, instSkip(file.els, file.owner, I, slot.paths.tpl, null));
    const name = slot.paths.get(slot.of.get(i));
    return name !== undefined && name === markup.htmlTrim(e.attrs.get(attr)) ? name : null;
  };
  // UI-WEB-427: whether the expansion of the instance `r` of the file `f` writes the attribute at its element `i`: the sample of its element, for
  // one of the states it names (the base state too for a combination), holds the attribute at the element of the same path. A sample that is
  // no source, or one being judged already (a cycle of samples), gives the instance its own finding and is not judged again here.
  const judging = new Set();
  // UI-WEB-544: the same judgement for `data-ds-open-slot` (`attr`): the sample of the element holds it at the node that the expansion writes.
  const closedJudgeOf = (f, attr = CLOSED) => (r, i) => {
    const rEl = f.els[r];
    const id = tagIdOf(rEl.attrs.get('data-ds'));
    const element = palette.get(id);
    if (element === undefined) return true;
    const names = tokens(rEl.attrs.get('data-ds-state'));
    // The composed result carries the attribute only where no named state removes it and the base or some named state writes it (UI-WEB-426),
    // so a named state holds it, and the base sample need not be read.
    const wanted = new Set(names);
    const former = working;
    for (const name of wanted) {
      const key = `${id}\0${name}`;
      if (judging.has(key)) return true;
      judging.add(key);
      let src;
      try { src = resolveSample(id, name, []); } finally { judging.delete(key); }
      if (src.fail !== undefined) return true;
      working = { rel: src.sample, id, state: name };
      let holds = false;
      // UI-WEB-519: a template slot takes no position on either side, so the element after it is at one path whether the point is filled or not.
      const path = elementPaths(f.els, r, instSkip(f.els, f.owner, r, src.marks.tplTop, src.marks.tplNames)).get(i);
      for (const [idx, p] of elementPaths(src.els, 0, sampleSkip(src.els, src.marks.tplTopIdx))) holds = holds || (p === path && src.els[idx].attrs.has(attr));
      working = former;
      if (holds) return true;
    }
    return false;
  };
  // UI-WEB-427: the judge also tells `passedPlace` which instance stands as the fill of a node slot or a template slot (UI-WEB-525), where its climb ends.
  const closedJudge = (f, attr = CLOSED) => {
    const judge = closedJudgeOf(f, attr);
    judge.isFill = (x) => fillRecordOf(f, x) !== null;
    return judge;
  };
  // The chain of the sample being built. A reading hook asks for a sample with no chain of its own and takes this one, so a cycle of samples
  // that only the hooks walk ends as a cycle too (UI-WEB-180).
  let building = [];
  const resolveSample = (id, state, from) => {
    const stack = from.length > 0 ? from : building;
    const at = stack.indexOf(id);
    if (at >= 0) return { fail: 'cycle', cut: at };
    const key = `${id}\0${state}`;
    let r = sources.get(key);
    // A failure read through an element of this chain is read again: from here that element closes a cycle (UI-WEB-180).
    if (r === undefined || (r.fail === 'source' && stack.some((x) => r.reach.has(x)))) {
      r = buildSource(id, state, [...stack, id]);
      // A cycle through an element above this sample depends on the path: not kept.
      if (r.fail !== 'cycle' || r.cut >= stack.length) sources.set(key, r);
    }
    if (r.fail === undefined) {
      for (let i = 0; i < stack.length; i++) if (r.reach.has(stack[i])) return { fail: 'cycle', cut: i };
    }
    return r;
  };
  // UI-WEB-467: an optional entry (a `<name>@<attr>` entry on an element of a sample that lacks `<attr>`) is element-wide: once any state sample marks
  // it at a node, it applies at the node of the same place in every state sample that holds the node and lacks the attribute and the entry. The sample
  // of a state is completed with the optional entries of the other states, read from their samples before any completion (no state is completed from
  // a completed one), so the single state and every composition of states read the same marks.
  let rawSources = new Map();
  const rawOf = (id, state, stack) => {
    const key = `${id}\0${state}`;
    if (!rawSources.has(key)) rawSources.set(key, buildSource(id, state, stack, true));
    return rawSources.get(key);
  };
  const entriesEdit = (T, e, entries) => {
    const add = entries.join(' ');
    const ts = spanOf(e, 'data-ds-text');
    if (ts === undefined) {
      const point = e.spans.reduce((hi, x) => Math.max(hi, x.end), nameEnd(T, e));
      return { start: point, end: point, insert: ` data-ds-text="${add}"` };
    }
    if (ts.valueEnd === ts.valueStart) return { start: ts.end, end: ts.end, insert: `="${add}"` };
    const v = T.slice(ts.valueStart, ts.valueEnd);
    if (v[0] === '"' || v[0] === "'") {
      return markup.htmlTrim(v.slice(1, -1)) === '' ? { start: ts.valueStart + 1, end: ts.valueEnd - 1, insert: add } : { start: ts.valueEnd - 1, end: ts.valueEnd - 1, insert: ` ${add}` };
    }
    return { start: ts.valueStart, end: ts.valueEnd, insert: `"${v} ${add}"` };
  };
  function completeOptional(id, state, own, stack, bad) {
    const element = palette.get(id);
    const order = element.states.map((x) => x.name);
    const missing = new Map(); // element index of `own` -> entries to add
    for (const st of during(element.states, (x) => ({ rel: x.sample || null, id, state: x.name }))) {
      if (st.name === state) continue;
      const o = rawOf(id, st.name, stack);
      if (o.fail !== undefined) continue;
      let pairs = null;
      for (const [entry, { idx }] of o.marks.texts) {
        const at = entry.indexOf('@');
        if (at < 0 || spanOf(o.els[idx], entry.slice(at + 1)) !== undefined) continue;
        if (pairs === null) pairs = pairedElements(o, own);
        const mine = pairs.get(idx);
        if (mine === undefined) continue;
        const attr = entry.slice(at + 1);
        const e = own.els[mine];
        // A state that holds the attribute gets the entry as well: there it is an ordinary text mark, the value of the state its default (UI-WEB-467).
        // Two names for one attribute at one node in two state samples break the rule of one entry per attribute (UI-WEB-174, UI-WEB-467): the
        // finding is that of the sample of the state that comes second in the palette, so the first state stays a source of its own.
        const clash = (own.marks.entriesOf.get(mine) || []).find((x) => x !== entry && x.endsWith(`@${attr}`));
        if (clash !== undefined) {
          if (order.indexOf(st.name) < order.indexOf(state)) return bad(`mark rule broken: two names mark the attribute ${attr} at the node ${elementPaths(own.els, 0, sampleSkip(own.els, own.marks.tplTopIdx)).get(mine)} (<${e.name}>): ${entry} in the sample of ${st.name} and ${clash} in the sample of ${state}`);
          continue;
        }
        if (own.marks.texts.has(entry)) continue;
        const list = missing.get(mine) || [];
        if (!list.includes(entry) && !list.some((x) => x.endsWith(`@${attr}`))) list.push(entry);
        missing.set(mine, list);
      }
    }
    if (missing.size === 0) return own;
    const edits = [...missing].map(([i, list]) => entriesEdit(own.T, own.els[i], list));
    const T = markup.applyEdits(own.T, edits);
    const els = markup.elements(T);
    const marks = readMarksOf(T, els, id, stack);
    // Defensive: a name that two completions bring onto one sample breaks the rules of the marks; the sample is then read as written.
    if (marks.error !== undefined || els.length === 0 || !els[0].closed) return own;
    return { ...own, T, els, marks };
  }
  const buildSource = (id, state, stack, raw = false) => {
    const declared = palette.get(id).states.find((s) => s.name === state);
    const former = note({ rel: declared === undefined || typeof declared.sample !== 'string' ? null : declared.sample, id, state });
    const outer = building;
    building = stack;
    let r;
    try { r = readSource(id, state, stack, raw); } finally { building = outer; }
    if (r.fail === 'source' && r.reach === undefined) r.reach = new Set([id]);
    working = former;
    return r;
  };
  const readSource = (id, state, stack, raw) => {
    // The names of an instance are checked against the states first, but the `base` of an element comes from its passport as written: with an
    // `extends` that names no element it may name a state the element lacks, so the state may be undeclared (UI-WEB-264).
    const declared = palette.get(id).states.find((s) => s.name === state);
    const rel = declared === undefined ? undefined : declared.sample;
    const sample = rel === undefined ? '-' : rel;
    const bad = (reason) => ({ fail: 'source', sample, reason: oneLine(reason) });
    if (rel === undefined) return bad(`sample missing: ${id} declares no sample for the state ${state}`);
    // UI-WEB-608: an element with a refused listed name has no usable sample.
    const refusedName = refusalOf(id);
    if (refusedName !== null) return bad(refusedName);
    const f = loadFile(rel);
    // `fileError` marks a file that cannot be read at all: `convert` keeps this text for it (UI-WEB-264) and says a file it could not parse
    // (UI-WEB-266) only of a file that reads but that it cannot work on.
    if (f.error) return { ...bad(f.missing ? `sample missing: ${rel} does not exist` : `sample unparsable: the file ${rel} is not valid UTF-8 markup`), fileError: true };
    const R = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
    if (R === undefined) return bad(`sample unparsable: no element of the file carries data-ds ${id}`);
    if (!R.closed) return bad(`sample unparsable: the root element of ${id} has no end tag`);
    // UI-WEB-403: an attribute that UI-WEB-401 refuses breaks the rules of the marks. It is judged on the file as written, since the expansion
    // of a nested instance writes back only the attributes it keeps (UI-WEB-399).
    // UI-WEB-545: and the attribute `data-ds-open-slot` on the same terms, the first refusal in document order.
    if (f.text.includes(CLOSED) || f.text.includes(OPEN)) {
      const refused = firstSlotRefusal(f.els, f.owner, [R], R, closedJudge(f), closedJudge(f, OPEN));
      if (refused !== null) return bad(`${refused.kind} slot refused: ${refused.why}`);
    }
    // UI-WEB-657: a refused `data-ds-text-inline` makes the sample no source, judged on the file as written.
    if (f.text.includes(markup.INLINE)) {
      const refused = inlineRefusals(f.els, f.owner, [R], R);
      if (refused.length > 0) return bad(`inline text refused: ${refused[0].why}`);
    }
    // UI-WEB-490, UI-WEB-491: a node slot that breaks the rules of the marks makes the sample no source, judged on the file as written.
    if (f.text.includes('data-ds-slot')) {
      const refused = nodeSlotRefusals(f, R, stack);
      if (refused.length > 0) return bad(`node slot refused: ${refused[0].why}`);
    }
    // UI-WEB-410: the root of the sample of an element that lists `ownedTags` has a tag from the list, as written.
    const rootList = tagsOf(id);
    if (rootList.length > 0 && !rootList.includes(startName(f.text, R))) return bad(rootTagReason(startName(f.text, R), id, rootList));
    try {
      const inside = f.els.filter((e) => e.start > R.start && e.start < R.end);
      const instances = findInstances(f, R.tagEnd, R.closeStart, NO_ELEMENTS);
      // Where a sample has marks or instances, an element no end tag closes makes the nesting uncertain, as it does for a file
      // being rewritten: the sample cannot be a source.
      const marked = ownedAttributesOf(palette, id).length > 0 || [R, ...inside].some((e) => e.attrs.has('data-ds-text') || e.attrs.has('data-ds-slot') || e.attrs.has('data-ds-attr'));
      if ((instances.length > 0 || marked) && inside.some((e) => !e.closed)) return bad('sample unparsable: an element inside the root has no end tag, so the nesting is uncertain');
      const ctx = newContext(f, 'refresh', stack, null);
      ctx.roots = new Set([R.index]);
      ctx.deps = [];
      ctx.keepInline = true;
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
        const read = new Set([id, ...ctx.deps.flatMap((d) => [...(d.reach || [])])]);
        return { ...bad(ctx.sourceReason !== undefined ? ctx.sourceReason : `an instance in the sample is ${(ctx.lines[0] || 'a finding').split(' ')[0]}`), reach: read };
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
      const marks = readMarksOf(T, els, id, stack);
      if (marks.error !== undefined) return bad(marks.error);
      // Defensive: the root is closed in the file and the edits lie inside instances, so the root of the expansion is closed as well.
      if (els.length === 0 || !els[0].closed) return bad('sample unparsable: the root of the expanded sample has no end tag');
      const own = { T, els, marks, rootClasses: tokens(els[0].attrs.get('class')), reach, height, sample: rel };
      return raw ? own : completeOptional(id, state, own, stack, bad);
    } catch (e) {
      if (e instanceof markup.ParseError) return bad(`sample unparsable: the expansion of the sample cannot be parsed: ${e.message}`);
      throw e;
    }
  };

  // UI-WEB-471: whether the element `el` of the file of `ctx` lies in an own fill of the sample it stands in (inside one of `ctx.roots`): in the content of a
  // slot element of an instance nested outside every fill, whose slot is no mark of X: it is listed in `data-ds-closed-slot`, or its name is recorded by several
  // passed-through nodes or marked on the own markup of X (the count of readMarks, UI-WEB-335, UI-WEB-338). A node slot at the top of the sample records no name.
  const inOwnFill = (ctx, el) => {
    const { els, owner } = ctx.file;
    const isFill = (a) => owner[a] >= 0 && els[a].attrs.has('data-ds-slot') && tokens(els[owner[a]].attrs.get('data-ds-state') || '').length > 0;
    let root = -1;
    let outer = -1;
    for (let a = el.parent; a >= 0; a = els[a].parent) {
      if (isFill(a)) outer = a;
      if (ctx.roots.has(a)) { root = a; break; }
    }
    if (root < 0 || outer < 0) return false;
    if (closedName(els[outer]) !== null) return true;
    if (!ctx.slotNames) ctx.slotNames = new Map();
    let names = ctx.slotNames.get(root);
    if (names === undefined) {
      names = { own: new Set(), count: new Map() };
      const rootEnd = els[root].end === null ? Infinity : els[root].end;
      for (let i = root + 1; i < els.length && els[i].start < rootEnd; i++) {
        const e = els[i];
        if (!e.attrs.has('data-ds-slot') || closedName(e) !== null || isTpl(e) || owner[i] < 0) continue;
        let blocked = false;
        for (let a = e.parent; a > root && !blocked; a = els[a].parent) blocked = isFill(a);
        if (blocked) continue;
        const key = markup.htmlTrim(e.attrs.get('data-ds-slot'));
        if (owner[i] === root) names.own.add(key);
        else if (!(owner[i] === i && e.closed && !e.void && owner[e.parent] === root && nodeSlotOf(e, ctx.stack))) names.count.set(key, (names.count.get(key) || 0) + 1);
      }
      ctx.slotNames.set(root, names);
    }
    const name = markup.htmlTrim(els[outer].attrs.get('data-ds-slot'));
    return !(names.count.get(name) === 1 && !names.own.has(name));
  };
  // Whether the unmarked copy `el` stands in the sample of an element (inside one of `ctx.roots`, outside every fill) and holds a text or
  // slot mark that passes through it (UI-WEB-330, UI-WEB-334): the same rule readMarks applies, read on the markup as written, so a name
  // that several passed-through nodes record, or that the element marks on its own markup, is no mark (UI-WEB-335, UI-WEB-338).
  const holdsThrough = (ctx, el) => {
    if (!ctx.roots || ctx.roots.size === 0) return false;
    // The element that fills a node slot of the instance around it is a fill, whatever it holds (UI-WEB-486).
    if (fillRecordOf(ctx.file, el.index) !== null) return false;
    const { els, owner } = ctx.file;
    if (markup.underInline(els, el.index)) return false;
    // A slot of an instance holds a fill; the slot of an unmarked copy or of the element itself holds a default.
    const isFill = (a) => owner[a] >= 0 && els[a].attrs.has('data-ds-slot') && tokens(els[owner[a]].attrs.get('data-ds-state') || '').length > 0;
    let root = -1;
    // A copy in the fill of a closed slot is a nested root there, and a mark inside it is a mark of X told by its node, whatever its name
    // (UI-WEB-430, UI-WEB-431): it needs none of the counting below. The content of an open fill is none of X's.
    // The outermost fill that holds the copy decides: a slot inside a closed fill holds the copy, so it is closed implicitly (UI-WEB-437).
    let inClosed = false;
    let outerFill = -1;
    // UI-WEB-538: a fill of an opened slot inside the closed fill holds the instance's own content, so a mark below it is no mark of X.
    let inOpened = false;
    for (let a = el.parent; a >= 0; a = els[a].parent) {
      if (isFill(a)) { outerFill = a; if (openName(els[a]) !== null) inOpened = true; }
      if (ctx.roots.has(a)) { root = a; break; }
    }
    if (root < 0) return false;
    if (outerFill >= 0) {
      if (closedName(els[outerFill]) === null) return false;
      if (inOpened) return false;
      inClosed = true;
    }
    if (inClosed) {
      for (let i = el.index; i < els.length && els[i].start < el.end; i++) {
        const e = els[i];
        if (!e.attrs.has('data-ds-text') && !e.attrs.has('data-ds-attr') && !(e.attrs.has('data-ds-slot') && closedName(e) === null && !isTpl(e))) continue;
        let blocked = false;
        for (let a = e.parent; i !== el.index && a >= el.index && !blocked; a = els[a].parent) blocked = isFill(a);
        if (!blocked) return true;
      }
      return false;
    }
    // The names of the root, counted once per root: the own ones, and how many passed-through nodes outside a fill record each.
    if (!ctx.names) ctx.names = new Map();
    let names = ctx.names.get(root);
    if (names === undefined) {
      names = { own: new Set(), count: new Map() };
      const keysOf = (e) => {
        const keys = [];
        if (e.attrs.has('data-ds-text')) for (const x of tokens(e.attrs.get('data-ds-text'))) keys.push(`t:${x}`);
        if (e.attrs.has('data-ds-slot') && closedName(e) === null && !isTpl(e)) keys.push(`s:${markup.htmlTrim(e.attrs.get('data-ds-slot'))}`);
        return keys;
      };
      const rootEnd = els[root].end === null ? Infinity : els[root].end;
      for (let i = root + 1; i < els.length && els[i].start < rootEnd; i++) {
        if (owner[i] < 0) continue;
        let blocked = false;
        for (let a = els[i].parent; a > root && !blocked; a = els[a].parent) blocked = isFill(a);
        if (blocked) continue;
        for (const k of keysOf(els[i])) {
          if (owner[i] === root) names.own.add(k);
          else names.count.set(k, (names.count.get(k) || 0) + 1);
        }
      }
      for (const k of keysOf(els[root])) names.own.add(k);
      ctx.names.set(root, names);
    }
    for (let i = el.index; i < els.length && els[i].start < el.end; i++) {
      const e = els[i];
      if (!e.attrs.has('data-ds-text') && !e.attrs.has('data-ds-slot') && !e.attrs.has('data-ds-attr')) continue;
      let blocked = false;
      for (let a = e.parent; i !== el.index && a >= el.index && !blocked; a = els[a].parent) blocked = isFill(a);
      if (blocked) continue;
      // An owned attribute that the sample passes through the copy is a mark of the element as well (UI-WEB-453).
      if (e.attrs.has('data-ds-attr') && nestedPlaceNames(tokens(e.attrs.get('data-ds-attr')), hasDs(e), nestedOf(tagIdOf(els[owner[i]].attrs.get('data-ds')))).length > 0) return true;
      const keys = [];
      if (e.attrs.has('data-ds-text')) for (const x of tokens(e.attrs.get('data-ds-text'))) keys.push(`t:${x}`);
      if (e.attrs.has('data-ds-slot') && closedName(e) === null && !isTpl(e)) keys.push(`s:${markup.htmlTrim(e.attrs.get('data-ds-slot'))}`);
      if (keys.some((k) => names.count.get(k) === 1 && !names.own.has(k))) return true;
    }
    return false;
  };

  // UI-WEB-662: where the sample of the element `id`, for the states `names` of one instance, lets a node hold phrasing markup:
  // {paths: the path of each such node -> the name of its entry, tplTop, tplNames}, or null where it lets none or the instance reads no sample.
  const permissions = new Map();
  const permissionOf = (id, names) => {
    const key = `${id}\0${names.join(' ')}`;
    if (permissions.has(key)) return permissions.get(key);
    // Set before the samples are read: a sample that leads back here finds no permission and ends.
    permissions.set(key, null);
    const list = consulted(id, names);
    if (list === null) return null;
    const srcs = list.map((n) => resolveSample(id, n, []));
    if (srcs.some((s) => s.fail !== undefined)) return null;
    let src = srcs[0];
    if (srcs.length > 1) {
      // As the instance composes them (UI-WEB-663): the permission is that of the composed result.
      const composed = composeSamples(src, list.slice(1).map((name, i) => ({ name, src: srcs[i + 1] })), { entries: [], slots: [] });
      if (composed.text === undefined) return null;
      const els = markup.elements(composed.text);
      const marks = readMarksOf(composed.text, els, id);
      if (marks.error !== undefined) return null;
      src = { els, marks };
    }
    const { els, marks } = src;
    if (marks.inlinePaths.size === 0) return null;
    const paths = new Map();
    for (const [i, p] of marks.paths) if (marks.inlinePaths.has(p)) paths.set(p, markup.htmlTrim(els[i].attrs.get(markup.INLINE)));
    const out = { paths, tplTop: marks.tplTop, tplNames: marks.tplNames };
    permissions.set(key, out);
    return out;
  };
  // The nodes of the instance at `I` of the parsed file `file` that may hold phrasing markup by `perm`, as {index -> the name of the entry}.
  const nodesPermitted = (file, I, perm) => {
    const out = new Map();
    if (perm === null) return out;
    for (const [i, p] of elementPaths(file.els, I, instSkip(file.els, file.owner, I, perm.tplTop, perm.tplNames))) {
      const name = perm.paths.get(p);
      if (name !== undefined && tokens(file.els[i].attrs.get('data-ds-text') || '').includes(name)) out.set(i, name);
    }
    return out;
  };
  const inlineNodesOf = (file, I) => nodesPermitted(file, I, permissionOf(tagIdOf(file.els[I].attrs.get('data-ds')), tokens(file.els[I].attrs.get('data-ds-state') || '')));

  function newContext(file, mode, stack, select) {
    // `found` holds the findings alone (the lines that fail a run); `lineBase` shifts the line of a start tag when `file` is a slice of a
    // file (the acceptance `convert` asks of an instance, UI-WEB-365); `tolerate(expansion, el)` names a drift that is no drift (UI-WEB-365).
    // `broken`: the offsets of the instances with a finding that a rewrite around them keeps as they are, in the order found, so those inside an
    // instance are among the ones added while it was judged (from `from`, never a search of the whole list); `current`: that of the one being judged.
    const ctx = { file, mode, stack, select, broken: [], from: 0, current: null, lines: [], found: [], failed: false, lineBase: 0, tolerate: undefined, regions: new Map(), done: new Map(), nodeParents: new Map(), counts: { refreshed: 0, unchanged: 0, compared: 0, unmarked: 0 } };
    // `ofInstance` false names a finding on an unmarked copy (the cap of nesting is read before the state): it fails the run as it did, but it is
    // no finding of an instance, which is all the acceptance of UI-WEB-365 judges.
    // The findings after which a rewrite around the instance writes over it all the same: a drift, and those whose element the facts of a closed
    // fill and of a node slot write the default over.
    ctx.keep = (at) => { if (ctx.broken[ctx.broken.length - 1] !== at) ctx.broken.push(at); };
    ctx.keeps = (line) => { if (ctx.current !== null && !/^EMBED-(DRIFT|NO-TARGET|NO-SLOT|NO-STATE) /.test(line)) ctx.keep(ctx.current); };
    ctx.finding = (line, ofInstance = true) => { ctx.failed = true; ctx.lines.push(line); if (ofInstance) ctx.found.push(line); ctx.keeps(line); };
    return ctx;
  }

  // The own element of the sample the file holds is no instance and no unmarked copy wherever it stands, inside a slot fill at any depth too
  // (UI-WEB-152): every walk into a fill or a copy skips it, as the walk of the file does. A context with no own element (a screen, a layout) has none.
  const ownOf = (ctx) => ctx.roots || NO_ELEMENTS;
  // Judges, and in `refresh` rewrites, the instance `el` of the file of `ctx` and the instances in its fills. Returns {edits: the
  // edits of the file (offsets of the original text, no two overlapping), failed}.
  function processInstance(ctx, el, parent, depth) {
    const names = tokens(el.attrs.get('data-ds-state') || '');
    const former = note({ rel: ctx.file.rel, id: tagIdOf(el.attrs.get('data-ds')), state: names.length === 0 ? null : names.join(' ') });
    const r = placedInstance(ctx, el, parent, depth);
    working = former;
    return r;
  }

  function placedInstance(ctx, el, parent, depth) {
    // UI-WEB-494: an instance in the fill of a node slot of an own fill has the instance that is filled as its parent, not the nested instance whose
    // slot holds the place.
    const { current, from } = ctx;
    ctx.current = el.start;
    ctx.from = ctx.broken.length;
    const r = judgeInstance(ctx, el, ctx.nodeParents.has(el.index) ? ctx.nodeParents.get(el.index) : parent, depth);
    ctx.current = current;
    ctx.from = from;
    // What the instance became, found again by the offset of its element: the fill of a node slot of an own fill is the text of its element as the
    // instances in it were refreshed (UI-WEB-494).
    ctx.done.set(el.start, { end: el.end, edits: r.edits });
    return r;
  }
  function judgeInstance(ctx, el, parent, depth) {
    const { text, els, rel } = ctx.file;
    const inst = readInstance(ctx.file, el, anyTags ? tagsOf : null);
    // UI-WEB-486: the element that fills a node slot of the instance around it is judged as if the record of the slot were not on it, and the expansion
    // writes the record back at the place of UI-WEB-178.
    // UI-WEB-525: the same for the element that carries `data-ds-fill`, which is no `data-ds-slot` of its own sample (UI-WEB-526): the expansion writes the
    // record back at the place of UI-WEB-529.
    const fillRec = fillRecordOf(ctx.file, el.index);
    if (fillRec !== null) {
      if (fillRec.attr === FILL) inst.fillRecord = fillRec.name;
      else {
        inst.fills = inst.fills.filter((f) => !(f.at === null && f.idx === el.index));
        inst.nodeRecord = fillRec.name;
      }
    }
    // An instance judged on its own text by a trial (`judgeAlone`) has the records that were read from the file it stands in.
    if (ctx.alone !== undefined && el.index === 0) {
      if (ctx.alone.fillRecord !== undefined) inst.fillRecord = ctx.alone.fillRecord;
      if (ctx.alone.nodeRecord !== undefined) {
        inst.fills = inst.fills.filter((f) => !(f.at === null && f.idx === 0));
        inst.nodeRecord = ctx.alone.nodeRecord;
      }
    }
    const at = `${rel}:${markup.lineOf(text, el.start) + ctx.lineBase}`;
    const tail = `${at} ${inst.id} ${inst.state}`;
    // UI-WEB-408: `EMBED-TAG-REFUSED <file>:<line> <ID> <state> <tag> <set>` names the node that carries the tag: the root of the instance, or a
    // nested root with its own element, state (`-` for an unmarked copy, which has none) and line. Null for any other finding.
    const refusedTagLine = (f) => {
      if (f.code !== 'EMBED-TAG-REFUSED') return null;
      if (f.node === null) return `${f.code} ${tail} ${f.arg}`;
      const n = els[f.node];
      const names = tokens(n.attrs.get('data-ds-state') || '');
      return `${f.code} ${rel}:${markup.lineOf(text, n.start) + ctx.lineBase} ${tagIdOf(n.attrs.get('data-ds'))} ${names.length === 0 ? '-' : names.join(',')} ${f.arg}`;
    };
    const selected = ctx.select === null || ctx.select(inst.id, inst.names);
    const nestedParent = { ids: palette.has(inst.id) ? [inst.id] : [], ents: [] };
    // The recursion over fills stops here (UI-WEB-180): nothing below an instance that deep is read, and it is untouched.
    if (depth > MAX_DEPTH) {
      if (selected && !inst.extension) ctx.finding(`EMBED-TOO-DEEP ${tail}`, inst.names.length > 0);
      return { edits: [], failed: true };
    }
    // The instances in the fills of an instance, each judged on its own, with the parent the instance is.
    const nested = (src = null) => {
      const per = new Map();
      let failed = false;
      // UI-WEB-486: the element of a fill of a node slot is judged whole (it may itself be an instance), where a content slot is judged inside.
      const nodePaths = inst.fills.some((f) => f.idx !== el.index) ? nodeSlotPathsOf(ctx.file, el.index) : null;
      // UI-WEB-661: the content of a listed inline text is judged like a fill, each instance in it on its own. The outermost such content holds the
      // rest: a text or a fill inside it is not read a second time.
      const inlined = [];
      if (inst.overrides.some((x) => x.markup !== undefined) && anyInline()) {
        // Only a text that the sample of the element lets hold markup: elsewhere nothing changes because some sample holds the attribute.
        const permitted = src === null ? inlineNodesOf(ctx.file, el.index)
          : nodesPermitted(ctx.file, el.index, { paths: new Map([...src.marks.paths].filter(([, p]) => src.marks.inlinePaths.has(p)).map(([i, p]) => [p, markup.htmlTrim(src.els[i].attrs.get(markup.INLINE))])), tplTop: src.marks.tplTop, tplNames: src.marks.tplNames });
        for (const x of inst.overrides.filter((y) => y.markup !== undefined && permitted.has(y.idx)).sort((a, b) => a.lo - b.lo)) {
          if (inlined.length === 0 || x.lo >= inlined[inlined.length - 1].hi) inlined.push({ lo: x.lo, hi: x.hi });
        }
      }
      for (const x of inlined) {
        const edits = [];
        for (const n of findInstances(ctx.file, x.lo, x.hi, ownOf(ctx))) {
          const r = processInstance(ctx, n, nestedParent, depth + 1);
          edits.push(...r.edits);
          failed = failed || r.failed;
        }
        ctx.regions.set(x.lo, edits);
        per.set(`t:${x.lo}`, { f: x, edits });
      }
      for (const f of inst.fills) {
        if (inlined.some((x) => f.es >= x.lo && f.es < x.hi)) continue;
        // UI-WEB-526: a `data-ds-slot` that stands beside a `data-ds-fill` is judged with the element, and its content is no fill of this instance.
        if (f.alsoFill) continue;
        if (nodePaths !== null && f.idx !== el.index && nodePaths.get(inst.pathOf(f.idx)) === f.name) {
          const edits = [];
          for (const n of findInstances(ctx.file, f.es, f.ee, ownOf(ctx))) {
            const r = processInstance(ctx, n, nestedParent, depth + 1);
            edits.push(...r.edits);
            failed = failed || r.failed;
          }
          if (!per.has(`n:${f.name}`)) per.set(`n:${f.name}`, { f, edits, node: true });
          continue;
        }
        // UI-WEB-533: a fill recorded by `data-ds-fill` is judged whole above; one that names no slot of the sample fills nothing.
        if (f.rec === 'fill') continue;
        if (!f.ok) continue;
        const edits = [];
        for (const n of findInstances(ctx.file, f.lo, f.hi, ownOf(ctx))) {
          const r = processInstance(ctx, n, nestedParent, depth + 1);
          edits.push(...r.edits);
          failed = failed || r.failed;
        }
        // What the instances in a fill became, found again by the offset of the fill: the content of a slot inside a closed fill is read by it
        // (UI-WEB-432), the instance that owns the slot being judged below the closed fill.
        ctx.regions.set(f.lo, edits);
        // A closed slot may repeat a name (UI-WEB-398), so it is kept apart from the fills that the instance names.
        const key = (f.closed || f.open) && f.at !== null ? `closed@${f.lo}` : f.name;
        if (!per.has(key)) per.set(key, { f, edits });
      }
      return { per, failed, all: [...per.values()].flatMap((x) => x.edits) };
    };
    // An element tagged `data-ds` with no state is an unmarked copy: it is left as written, but the marked instances inside it are judged
    // on their own (UI-WEB-152, UI-WEB-190). A copy is no level of instance nesting and no parent, so they keep this one's depth and parent.
    const insideCopy = () => {
      const edits = [];
      let failed = false;
      if (el.closed && !el.void) {
        for (const n of findInstances(ctx.file, el.tagEnd, el.closeStart, ownOf(ctx))) {
          const r = processInstance(ctx, n, parent, depth);
          edits.push(...r.edits);
          failed = failed || r.failed;
        }
      }
      return { edits, failed };
    };
    if (inst.extension) {
      // The extension itself is never replaced, but the marked instances inside it are judged like those inside an unmarked copy
      // (UI-WEB-159); an extension inside an extension follows the same rule.
      if (selected) { ctx.lines.push(`EMBED-EXTENSION ${at} ${inst.id}`); ctx.counts.unchanged++; }
      const inside = insideCopy();
      return { edits: inside.edits, failed: inside.failed };
    }
    if (!selected) {
      // Neither rewritten nor reported, but an instance in its fills is selected on its own.
      if (inst.names.length === 0) return { edits: insideCopy().edits, failed: false };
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
      if (ctx.mode === 'check') { ctx.counts.unmarked++; return { edits: [], failed: insideCopy().failed }; }
      // A copy that holds a mark of the element whose sample it stands in is plain markup there (UI-WEB-334): no finding of its own.
      if (holdsThrough(ctx, el)) { const c = insideCopy(); return { edits: c.edits, failed: c.failed }; }
      ctx.finding(`EMBED-NO-STATE ${at} ${inst.id}`);
      return { edits: insideCopy().edits, failed: true };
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
    // UI-WEB-485: the `data-ds-slot` on the root of an instance at the top of the sample of an element, which no sample it reads marks, is the record of a node
    // slot of that element: no fill of this instance, and the expansion keeps it for the readers of the sample.
    // UI-WEB-493: so is the one on the root of an instance inside an own fill of the sample, unless its root lists `data-ds-closed-slot` (UI-WEB-496):
    // readMarks of the expanded sample reads the same rule, so the record kept here is the one it takes for a node slot.
    const inSample = inst.nodeRecord === undefined && el.attrs.has('data-ds-slot') && ctx.roots !== undefined && ctx.roots.size > 0 && el.parent >= 0 && el.closed && !el.void;
    if (inSample && (ctx.roots.has(ctx.file.owner[el.parent]) || (closedName(el) === null && inOwnFill(ctx, el)))) {
      const mine = inst.fills.find((f) => f.at === null && f.idx === el.index);
      if (mine !== undefined && NAME_RE.test(mine.name) && !srcs.some((s) => s.marks.slots.has(mine.name) || s.marks.nodeSlots.has(mine.name))) {
        inst.fills = inst.fills.filter((f) => f !== mine);
        inst.nodeRecord = mine.name;
      }
    }
    let src = srcs[srcs.length - 1];
    if (baseSrc !== null) {
      // Several samples: the composition of UI-WEB-221, in which a conflict at a place the instance overrides or fills is cleared.
      const composed = composeSamples(baseSrc, named.map((name, i) => ({ name, src: srcs[i + 1] })), {
        entries: inst.overrides.filter((x) => x.value !== null || (x.markup !== undefined && srcs.some((s) => s.marks.inlinePaths.has(inst.pathOf(x.idx))))).map((x) => x.entry),
        slots: inst.fills.filter((f) => f.ok && f.rec !== 'fill').map((f) => f.name),
      });
      if (composed.large) return fail(`EMBED-TOO-LARGE ${tail}`);
      if (composed.unusable !== undefined) return unparsable(composed.unusable.sample, `sample unusable for the combination: ${composed.why}`);
      if (composed.conflicts !== undefined) {
        for (const c of composed.conflicts) ctx.finding(`EMBED-STATE-CONFLICT ${tail} ${c.place} ${c.s1} ${c.s2}`);
        return { edits: [], failed: true };
      }
      let els;
      try { els = markup.elements(composed.text); } catch (e) { if (!(e instanceof markup.ParseError)) throw e; els = []; }
      const marks = els.length === 0 ? { error: 'sample unparsable: the composed text cannot be parsed' } : readMarksOf(composed.text, els, inst.id, ctx.stack);
      // The composition broke a rule of the marks (UI-WEB-174): no sample to expand.
      if (marks.error !== undefined) return unparsable(baseSrc.sample, marks.error.replace('mark rule broken: ', 'mark rule broken in the composed text: '));
      // Defensive, as for a sample: every sample that is composed has a closed root.
      if (!els[0].closed) return unparsable(baseSrc.sample, 'sample unparsable: the root of the composed text has no end tag');
      src = { T: composed.text, els, marks, rootClasses: tokens(els[0].attrs.get('class')) };
    }
    const own = expand(src, inst, text, ownedOfParent(parent), ownedOfElement(inst.id), null, (f) => fillMarksName(ctx.file, f), ctx.keepInline === true);
    if (own.findings !== undefined) {
      for (const f of own.findings) ctx.finding(refusedTagLine(f) || `${f.code} ${tail} ${f.arg}`);
      // An element at the place of a node slot under another name is written over (UI-WEB-487), whatever else it is refused for.
      if (own.findings.some((x) => x.code === 'EMBED-NO-SLOT') && ctx.broken[ctx.broken.length - 1] === el.start) ctx.broken.pop();
      if (own.findings.some((x) => x.markupLost)) ctx.keep(el.start);
      return { edits: [], failed: true };
    }
    if (own.text.length > MAX_SIZE) return fail(`EMBED-TOO-LARGE ${tail}`);
    // UI-WEB-494: the elements that fill a node slot of an own fill, and the instances in them, which have this instance as their parent.
    const ownNodeFills = [];
    if (src.marks.ownNodes.length > 0) {
      const places = inst.nodePlaces();
      for (const nd of src.marks.ownNodes) {
        const f = places.get(nd.place);
        if (f === undefined || f.name !== nd.name) continue;
        ownNodeFills.push({ nd, f });
        for (const x of findInstances(ctx.file, f.es, f.ee, ownOf(ctx))) ctx.nodeParents.set(x.index, nestedParent);
      }
    }
    const n = nested(src);
    const current = text.slice(el.start, el.end);
    // UI-WEB-153: a nested instance with such a finding keeps its bytes where the expansion would write over it; where it cannot be written around,
    // the instance is not written.
    const broken = ctx.broken.length === ctx.from ? [] : ctx.broken.slice(ctx.from).filter((at) => at > el.start && at < el.end).sort((a, b) => a - b);
    // A text that stays as the file holds it has lost nothing.
    const around = (written) => (broken.length === 0 || written === current ? written : keepBroken(ctx, el, src, inst, written, broken));
    const kept = around(own.text);
    const dirty = kept !== null && kept !== current;
    if (ctx.mode === 'check') {
      ctx.counts.compared++;
      if (!dirty) return { edits: [], failed: false };
      if (ctx.tolerate !== undefined && ctx.tolerate(kept, el)) return { edits: [], failed: false };
      // UI-WEB-164: an instance tagged with an older plain-integer version is catch-up debt, tolerated unless `--release`.
      const tag = markup.htmlTrim(el.attrs.get('data-ds'));
      const declared = tag.slice(tag.indexOf('@') + 1);
      const version = element.version;
      if (!release && tag.includes('@') && CANONICAL_VERSION_RE.test(declared) && Number.isSafeInteger(Number(declared)) && Number.isSafeInteger(version) && Number(declared) < version) {
        ctx.lines.push(`DEBT-EMBED-DRIFT ${at} ${inst.id}@${declared} ${inst.state}, current version is ${version}`);
      } else {
        const states = baseSrc === null ? [{ name: named[0], src }] : [{ name: base, src: baseSrc }].concat(named.map((name, i) => ({ name, src: srcs[i + 1] })));
        const hint = tails ? hints.drift({ inst, file: ctx.file, el, parent, depth, stack: ctx.stack, states, src, expected: kept }) : '';
        ctx.finding(`EMBED-DRIFT ${tail}${hint}`);
      }
      return { edits: [], failed: false };
    }
    if (!dirty) { ctx.counts.unchanged++; return { edits: n.all, failed: n.failed }; }
    ctx.counts.refreshed++;
    // The fills are the ones the instances in them were refreshed into.
    const fillTexts = new Map();
    // The range of each fill in offsets of the instance, and the fills that the expansion takes: those it keeps (UI-WEB-669). An edit carries in
    // `notes` the lines of UI-WEB-669 of its text; those of a fill reach the edit of this instance only when the expansion takes the fill.
    const notes = new Map();
    const noted = (key, list) => notes.set(key, list.flatMap((x) => x.notes || []));
    const ranges = new Map();
    const keep = (key, lo, hi) => ranges.set(key, [lo - el.start, hi - el.start]);
    const taken = new Set();
    fillTexts.get = (key) => { taken.add(key); return Map.prototype.get.call(fillTexts, key); };
    for (const [name, { f, edits, node }] of n.per) {
      const lo = node ? f.es : f.lo;
      keep(name, lo, node ? f.ee : f.hi);
      noted(name, edits);
      fillTexts.set(name, markup.applyEdits(text.slice(lo, node ? f.ee : f.hi), edits.map((e) => ({ start: e.start - lo, end: e.end - lo, insert: e.insert }))));
    }
    // The content of a slot that is a mark inside a closed fill (UI-WEB-432): the instance's own, its instances refreshed as in any fill.
    for (const [at, rec] of src.marks.closed.length > 0 ? inst.closedRec() : []) {
      if (rec.slot === null || !rec.slot.ok) continue;
      let edits = ctx.regions.get(rec.slot.lo) || [];
      // The fill of a plain slot is the content of an element that is no instance, so no fill of an instance names it: the instances in it were refreshed
      // as part of the fill of the closed slot around it, and each stands in `ctx.done` (UI-WEB-501).
      if (rec.slot.plain === true) {
        edits = [];
        for (const x of findInstances(ctx.file, rec.slot.lo, rec.slot.hi, NO_ELEMENTS)) {
          const d = ctx.done.get(x.start);
          if (d !== undefined) edits.push(...d.edits);
        }
      }
      keep(`s:${rec.slot.name}@${at}`, rec.slot.lo, rec.slot.hi);
      noted(`s:${rec.slot.name}@${at}`, edits);
      fillTexts.set(`s:${rec.slot.name}@${at}`, markup.applyEdits(text.slice(rec.slot.lo, rec.slot.hi), edits.map((e) => ({ start: e.start - rec.slot.lo, end: e.end - rec.slot.lo, insert: e.insert }))));
    }
    // An inline text at a mark inside a closed fill, with the instances in it refreshed as part of that fill (UI-WEB-661).
    for (const rec of src.marks.hasInline && src.marks.closed.length > 0 ? inst.closedRec().values() : []) {
      for (const held of rec.markup.values()) {
        const edits = [];
        for (const x of findInstances(ctx.file, held.lo, held.hi, ownOf(ctx))) {
          const d = ctx.done.get(x.start);
          if (d !== undefined) edits.push(...d.edits);
        }
        keep(`t:${held.lo}`, held.lo, held.hi);
        noted(`t:${held.lo}`, edits);
        fillTexts.set(`t:${held.lo}`, markup.applyEdits(text.slice(held.lo, held.hi), edits.map((e) => ({ start: e.start - held.lo, end: e.end - held.lo, insert: e.insert }))));
      }
    }
    // The element of a node slot of an own fill, as the instances in it were refreshed (UI-WEB-494).
    for (const { nd, f } of ownNodeFills) {
      const edits = [];
      for (const x of findInstances(ctx.file, f.es, f.ee, ownOf(ctx))) {
        const d = ctx.done.get(x.start);
        if (d !== undefined) edits.push(...d.edits);
      }
      keep(`o:${nd.place}`, f.es, f.ee);
      noted(`o:${nd.place}`, edits);
      fillTexts.set(`o:${nd.place}`, markup.applyEdits(text.slice(f.es, f.ee), edits.map((e) => ({ start: e.start - f.es, end: e.end - f.es, insert: e.insert }))));
    }
    const final = expand(src, inst, text, ownedOfParent(parent), ownedOfElement(inst.id), fillTexts, (f) => fillMarksName(ctx.file, f), ctx.keepInline === true);
    const written = around(final.text);
    if (written === null || written === current) { ctx.counts.refreshed--; ctx.counts.unchanged++; return { edits: written === null ? [] : n.all, failed: n.failed }; }
    // The fills grew by the instances refreshed in them: the bound holds for what would be written.
    if (written.length > MAX_SIZE) { ctx.counts.refreshed--; return fail(`EMBED-TOO-LARGE ${tail}`); }
    // What a kept instance holds is as the file has it, so it is no nested instance of another state (UI-WEB-669).
    const filled = [...taken].filter((k) => ranges.has(k)).map((k) => ranges.get(k));
    const note = hints.nestedState(inst.id, current, written, src.marks, filled);
    const said = (note === '' ? [] : [`EMBED-NESTED-STATE ${at} ${note}`]).concat([...taken].flatMap((k) => notes.get(k) || []));
    return { edits: [{ start: el.start, end: el.end, insert: written, notes: said }], failed: n.failed };
  }

  // UI-WEB-153: `written`, the expansion of the instance `el`, with each element of `broken` (the offsets of the kept ones, in order) as the
  // file holds it. The element is found in the expansion at its node (UI-WEB-431); one that `written`
  // holds already stays. null when one of them has no node there.
  function keepBroken(ctx, el, src, inst, written, broken) {
    const { text, els, rel } = ctx.file;
    const nodesIn = (file, root) => {
      const isInst = (o) => o >= 0 && o !== root && tokens(file.els[o].attrs.get('data-ds-state') || '').length > 0;
      const paths = elementPaths(file.els, root, instSkip(file.els, file.owner, root, inst.tplTop, inst.tplNames));
      return closedNodes(file.els, file.owner, root, isInst, paths, true, tagSeg(file.els, anyTags ? tagsOf : null), () => false, fillSkip(file.els, inst.tplNames)).cp;
    };
    // The outermost ones, as the file holds them.
    const held = [];
    let end = 0;
    for (const start of broken) {
      if (start < end) continue;
      const done = ctx.done.get(start);
      end = done.end;
      held.push({ start, bytes: markup.applyEdits(text.slice(start, end), done.edits.map((e) => ({ start: e.start - start, end: e.end - start, insert: e.insert }))) });
    }
    // No sample holds an instance with such a finding (it would be no source), so a text with as many of them as the file has lost none, and no
    // node is looked for: that walk costs the whole depth of the instance, at every level above the finding.
    const current = text.slice(el.start, el.end);
    const times = (hay, bytes) => {
      let n = 0;
      for (let at = hay.indexOf(bytes); at >= 0; at = hay.indexOf(bytes, at + bytes.length)) n++;
      return n;
    };
    if ([...new Set(held.map((x) => x.bytes))].every((bytes) => times(written, bytes) >= times(current, bytes))) return written;
    const out = parseFile(rel, written);
    const was = nodesIn(ctx.file, el.index);
    const now = new Map([...nodesIn(out, 0)].map(([i, at]) => [at, i]));
    // The element that starts at `at`: a binary search, since `els` is in document order and a file holds many composites.
    const indexAt = (at) => {
      let lo = 0;
      for (let hi = els.length; lo < hi;) {
        const mid = (lo + hi) >> 1;
        if (els[mid].start < at) lo = mid + 1; else hi = mid;
      }
      return lo;
    };
    const edits = [];
    for (const { start, bytes } of held) {
      const i = indexAt(start);
      const to = was.has(i) ? now.get(was.get(i)) : undefined;
      if (to === undefined || out.els[to].attrs.get('data-ds') !== els[i].attrs.get('data-ds')) {
        if (written.includes(bytes)) continue;
        return null;
      }
      edits.push({ start: out.els[to].start, end: out.els[to].end, insert: bytes });
    }
    return markup.applyEdits(written, edits);
  }

  // UI-WEB-370, UI-WEB-371: the lines for the state samples of every palette element whose own declarations are refused by UI-WEB-248,
  // with no instance needed. `EMBED-SOURCE-UNPARSABLE <file>:<line> <ID> <state> <sample> <reason>`, at the start tag of the element
  // that carries the first refused declaration of the sample, one line per state. A missing or unparsable sample and a declaration that
  // only breaks UI-WEB-247 are no findings here: an instance that reads the sample finds them (UI-WEB-182).
  function sampleDeclarationFindings() {
    const out = [];
    // UI-WEB-374: a file whose bytes lack `data-ds-attr` is not parsed and asks for no stylesheet; each file is looked at once.
    const holds = new Map();
    const holdsDeclaration = (rel) => {
      if (!holds.has(rel)) {
        let bytes = null;
        try {
          bytes = bytesOf(rel);
        } catch (e) {
          if (e.code !== 'ENOENT' && e.code !== 'EISDIR') throw e;
        }
        holds.set(rel, bytes !== null && bytes.toString('latin1').includes('data-ds-attr'));
      }
      return holds.get(rel);
    };
    for (const [id, element] of palette) {
      const props = customPropertiesOf(palette, id);
      // UI-WEB-607: an admitted `style` of the spec is judged on the root of every state sample, one with no declaration too.
      const listedStyle = props.length > 0 && ownedAttributesOf(palette, id).includes('style');
      for (const state of during(element.states, (x) => ({ rel: typeof x.sample === 'string' ? x.sample : null, id, state: x.name }))) {
        const rel = state.sample;
        if (typeof rel !== 'string' || !isJudged(rel) || (!listedStyle && !holdsDeclaration(rel))) continue;
        const f = loadFile(rel);
        if (f.error) continue;
        const R = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
        if (R === undefined || !R.closed) continue;
        // The declarations of X are those on the elements whose nearest `data-ds` ancestor-or-self is its root (UI-WEB-247): one inside an
        // instance belongs to that instance and is judged with the sample of its own element.
        let refusal = null;
        for (const e of f.els) {
          const styled = listedStyle && e === R;
          if (e.start < R.start || e.start >= R.end || f.owner[e.index] !== R.index || (!styled && !e.attrs.has('data-ds-attr')) || markup.underInline(f.els, e.index)) continue;
          const names = tokens(e.attrs.get('data-ds-attr')).filter((n) => NAME_RE.test(n));
          const denied = names.find((n) => deniedByName(n, e === R && props.length > 0));
          let why = denied !== undefined ? deniedReason(denied, id) : sheetRefusal(names, readSheets, id);
          // UI-WEB-382: the value of a `style` that the root declares is judged as an instance judges it, whether or not one reads the sample.
          if (why === null && (styled || names.includes('style')) && e.attrs.has('style')) {
            const bad = styleRefusal(e.attrs.get('style'), props);
            if (bad !== null) why = styleReason(bad, id);
          }
          if (why !== null) { refusal = { at: e, why }; break; }
        }
        if (refusal !== null) out.push(`EMBED-SOURCE-UNPARSABLE ${rel}:${markup.lineOf(f.text, refusal.at.start)} ${id} ${state.name} ${rel} ${oneLine(refusal.why)}`);
      }
    }
    return out;
  }

  // UI-WEB-606, UI-WEB-607: one `EMBED-OWNED-REFUSED <spec> <ID> <reason>` line per element whose `ownedAttributes` holds a refused name, whether
  // or not an instance or a sample uses the element.
  function listedAttributeFindings() {
    const out = [];
    for (const [id, element] of during(palette, () => null)) {
      const why = refusalOf(id);
      if (why !== null) out.push(`EMBED-OWNED-REFUSED ${element.path} ${id} ${oneLine(why)}`);
    }
    return out;
  }

  // UI-WEB-401, UI-WEB-402: `EMBED-CLOSED-SLOT <file>:<line> <name> <reason>`, one line per element that carries a refused
  // `data-ds-closed-slot`, in every sample file that a command reads: the state samples of every palette element (an instance need not
  // reach them) and the samples of the screens and layouts. A place is passed through (UI-WEB-330) where the element lies on a node whose
  // nearest `data-ds` ancestor-or-self is a nested root, outside every fill; the own markup of the sample and a fill are none. A screen or
  // a layout has no own element, so the instances written in it are the nested roots: the expansion of an instance carries the attribute
  // of the element it expands (UI-WEB-399) and is judged as part of the instance, while the markup of the screen itself is no place.
  function closedSlotFindings() {
    const out = [];
    // UI-WEB-545: `EMBED-OPEN-SLOT` lines for `data-ds-open-slot`, on the same terms as the closed slots; a file that holds either is parsed once.
    // The files that hold a refused attribute: `refresh` writes none of them (UI-WEB-402).
    const refused = new Set();
    const rels = new Set(shownBy.keys());
    for (const element of palette.values()) for (const st of element.states) if (typeof st.sample === 'string') rels.add(st.sample);
    for (const rel of during([...rels].sort(cmp), whereOf)) {
      if (!isJudged(rel)) continue;
      let bytes = null;
      try {
        bytes = bytesOf(rel);
      } catch (e) {
        if (e.code !== 'ENOENT' && e.code !== 'EISDIR') throw e;
      }
      // A file whose bytes lack the name holds no such attribute and is not parsed (as UI-WEB-374 does for `data-ds-attr`).
      if (bytes === null || !(bytes.toString('latin1').includes(CLOSED) || bytes.toString('latin1').includes(OPEN))) continue;
      const f = loadFile(rel);
      if (f.error) continue;
      const ids = new Set((shownBy.get(rel) || []).map((e) => e.id));
      for (const [id, element] of palette) if (element.states.some((st) => st.sample === rel)) ids.add(id);
      const roots = [];
      for (const id of ids) {
        const R = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
        if (R !== undefined) roots.push(R);
      }
      for (const { e, why } of closedRefusals(f.els, f.owner, roots, null, closedJudge(f))) {
        const written = markup.htmlTrim(e.attrs.get(CLOSED));
        refused.add(rel);
        out.push(`EMBED-CLOSED-SLOT ${rel}:${markup.lineOf(f.text, e.start)} ${written === '' ? '-' : oneLine(written)} ${why}`);
      }
      for (const { e, why } of openRefusals(f.els, f.owner, roots, null, closedJudge(f, OPEN))) {
        const written = markup.htmlTrim(e.attrs.get(OPEN));
        refused.add(rel);
        out.push(`EMBED-OPEN-SLOT ${rel}:${markup.lineOf(f.text, e.start)} ${written === '' ? '-' : oneLine(written)} ${why}`);
      }
    }
    return { lines: out, refused };
  }

  // UI-WEB-657: `EMBED-TEXT-INLINE <file>:<line> <name> <reason>`, one line per element that carries a refused `data-ds-text-inline`, in the same
  // files as the closed slots. A file that holds one is not written.
  function inlineFindings() {
    const out = [];
    const refused = new Set();
    if (!anyInline()) return { lines: out, refused };
    const rels = new Set(shownBy.keys());
    for (const element of palette.values()) for (const st of element.states) if (typeof st.sample === 'string') rels.add(st.sample);
    for (const rel of during([...rels].sort(cmp), whereOf)) {
      if (!isJudged(rel)) continue;
      let bytes = null;
      try {
        bytes = bytesOf(rel);
      } catch (e) {
        if (e.code !== 'ENOENT' && e.code !== 'EISDIR') throw e;
      }
      if (bytes === null || !bytes.includes(markup.INLINE)) continue;
      const f = loadFile(rel);
      if (f.error) continue;
      const ids = new Set((shownBy.get(rel) || []).map((e) => e.id));
      for (const [id, element] of palette) if (element.states.some((st) => st.sample === rel)) ids.add(id);
      const roots = [];
      for (const id of ids) {
        const R = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
        if (R !== undefined) roots.push(R);
      }
      for (const { e, why } of inlineRefusals(f.els, f.owner, roots)) {
        const written = markup.htmlTrim(e.attrs.get(markup.INLINE));
        refused.add(rel);
        out.push(`EMBED-TEXT-INLINE ${rel}:${markup.lineOf(f.text, e.start)} ${written === '' ? '-' : oneLine(written)} ${why}`);
      }
    }
    return { lines: out, refused };
  }

  // UI-WEB-490: `EMBED-NODE-SLOT <file>:<line> <name> <reason>`, one line per refused node slot, in every state sample of every palette element (an
  // instance need not reach it, as UI-WEB-402 says of the closed slot). A file whose bytes lack `data-ds-slot` holds none and is not parsed.
  function nodeSlotFindings() {
    const out = [];
    const refused = new Set();
    const done = new Set();
    const holds = new Map();
    const holdsSlot = (rel) => {
      if (!holds.has(rel)) {
        let bytes = null;
        try {
          bytes = bytesOf(rel);
        } catch (e) {
          if (e.code !== 'ENOENT' && e.code !== 'EISDIR') throw e;
        }
        holds.set(rel, bytes !== null && bytes.toString('latin1').includes('data-ds-slot'));
      }
      return holds.get(rel);
    };
    for (const [id, element] of palette) {
      for (const state of during(element.states, (x) => ({ rel: typeof x.sample === 'string' ? x.sample : null, id, state: x.name }))) {
        const rel = state.sample;
        if (typeof rel !== 'string' || !isJudged(rel) || !holdsSlot(rel)) continue;
        const f = loadFile(rel);
        if (f.error) continue;
        const R = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
        if (R === undefined || !R.closed) continue;
        for (const { e, name, why } of nodeSlotRefusals(f, R, [id])) {
          if (done.has(`${rel}\0${e.start}`)) continue;
          done.add(`${rel}\0${e.start}`);
          refused.add(rel);
          out.push(`EMBED-NODE-SLOT ${rel}:${markup.lineOf(f.text, e.start)} ${name} ${why}`);
        }
      }
    }
    return { lines: out, refused };
  }

  // UI-WEB-411: the root tag of every state sample of every element that lists `ownedTags`, judged with or without an instance that reads
  // the sample. `EMBED-SOURCE-UNPARSABLE <file>:<line> <ID> <state> <sample> <reason>` at the start tag of the root, one line per state; a
  // missing or unparsable sample is no finding here (an instance that reads it finds that), and a sample is never rewritten for it.
  function sampleTagFindings() {
    const out = [];
    for (const [id, element] of palette) {
      const list = tagsOf(id);
      if (list.length === 0) continue;
      for (const state of during(element.states, (x) => ({ rel: typeof x.sample === 'string' ? x.sample : null, id, state: x.name }))) {
        const rel = state.sample;
        if (typeof rel !== 'string' || !isJudged(rel)) continue;
        const f = loadFile(rel);
        if (f.error) continue;
        const R = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
        if (R === undefined || !R.closed) continue;
        const tag = startName(f.text, R);
        if (!list.includes(tag)) out.push(`EMBED-SOURCE-UNPARSABLE ${rel}:${markup.lineOf(f.text, R.start)} ${id} ${state.name} ${rel} ${oneLine(rootTagReason(tag, id, list))}`);
      }
    }
    return out;
  }

  // `check` and the judging half of `refresh` over every sample: the lines, the failing ones alone (`found`) and what `refresh` would write.
  function checkAll(command, tolerateIn = null, only = o.only) {
    // Every sample read and judged. An unparsable one is a finding and stays as it is.
    const select = selectedBy(only);
    const lines = [];
    const found = [];
    const fails = (line) => { failing = true; lines.push(line); found.push(line); };
    let failing = false;
    const counts = { refreshed: 0, unchanged: 0, compared: 0, unmarked: 0 };
    const results = [];
    // UI-WEB-580: the unmarked copies of the files with no `data-ds-state` that `check` does not judge, and how many files hold them.
    const bareCopies = { copies: 0, files: 0 };
    for (const rel of during([...shownBy.keys()].sort(cmp), whereOf)) {
      if (!isJudged(rel)) continue;
      const abs = path.join(o.root, ...rel.split('/'));
      let bytes;
      try {
        bytes = bytesOf(rel);
      } catch (e) {
        // A path that is no file any more (a directory put in its place after the palette was read) is a file that is not there.
        if (e.code !== 'ENOENT' && e.code !== 'EISDIR') throw e;
        // A file that is not there holds no marked instance: the check skips it silently (UI-WEB-172), refresh reports it.
        if (command !== 'check') fails(`EMBED-UNPARSABLE ${rel}`);
        continue;
      }
      // UI-WEB-172: the check judges a file whose bytes contain `data-ds-state` and no other, whatever its markup or encoding. The test
      // is on the raw bytes (latin1 keeps ASCII and never throws). Such a file is still walked for its unmarked copies (UI-WEB-580),
      // by the same rules as a marked one, and nothing else of the walk is kept: no line, no finding, silent where it is unparsable.
      const bare = command === 'check' && !bytes.toString('latin1').includes('data-ds-state');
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
        ctx = newContext(f, command, stack, select);
        if (tolerateIn !== null) ctx.tolerate = tolerateIn(f);
        ctx.roots = own;
        for (const el of outer) edits.push(...processInstance(ctx, el, parent, 1).edits);
      } catch (e) {
        // A RangeError is a stack that ran out or two edits that overlap: the file is refused whole, never a crash.
        if (e instanceof markup.ParseError || e instanceof RangeError) {
          if (!bare) fails(`EMBED-UNPARSABLE ${rel}`);
          continue;
        }
        throw e;
      }
      if (bare) {
        const n = ctx.counts.unmarked;
        counts.unmarked += n;
        bareCopies.copies += n;
        if (n > 0) bareCopies.files++;
        continue;
      }
      lines.push(...ctx.lines);
      found.push(...ctx.found);
      failing = failing || ctx.failed;
      for (const k of Object.keys(counts)) counts[k] += ctx.counts[k];
      if (command !== 'check' && edits.length > 0) results.push({ abs, rel, text: markup.applyEdits(f.text, edits), notes: edits.flatMap((x) => x.notes || []) });
    }

    // UI-WEB-370, UI-WEB-371, UI-WEB-373: the declarations of every state sample of every palette element are judged with or without an
    // instance that reads the sample, whatever `--only` and `--elements` select (UI-WEB-372). A sample cannot be rewritten for a refused
    // declaration, so this only adds findings.
    for (const line of sampleDeclarationFindings()) fails(line);
    // UI-WEB-606, UI-WEB-607: the `ownedAttributes` of every element, on the same terms.
    for (const line of listedAttributeFindings()) fails(line);
    // UI-WEB-401, UI-WEB-402: the same for the attribute `data-ds-closed-slot` of every sample, whatever the options select.
    const closed = closedSlotFindings();
    for (const line of closed.lines) fails(line);
    const inline = inlineFindings();
    for (const line of inline.lines) fails(line);
    // UI-WEB-490: the node slots of every state sample, on the same terms.
    const nodes = nodeSlotFindings();
    for (const line of nodes.lines) fails(line);
    // UI-WEB-411: the root tag of every state sample of every element that lists `ownedTags`, on the same terms.
    for (const line of sampleTagFindings()) fails(line);
    // UI-WEB-390, UI-WEB-393, UI-WEB-394: every pair of states of every element, for `check` and `refresh`, whatever the options select.
    for (const line of stateIndistinctFindings()) fails(line);
    return { lines, found, failing, counts, results, closed, nodes, inline, bareCopies };
  }

  // What a trial of a mark reads (ui-web-embed-hints.cjs). A trial asks `check` what it finds, with the files and caches it holds in place
  // and no tail: in the state samples of the element `id`, whatever the options select, and in one instance judged on the text `text`.
  const untailed = (fn) => {
    const former = [tails, probed];
    tails = false;
    try { return fn(); } finally { [tails, probed] = former; }
  };
  const failingOf = (id) => untailed(() => {
    probed = new Set(palette.get(id).states.map((x) => x.sample).filter((x) => typeof x === 'string'));
    return checkAll('check', null, []).found;
  });
  const judgeAlone = (j, text) => untailed(() => {
    const file = parseFile(j.file.rel, text);
    const ctx = newContext(file, 'check', j.stack, null);
    ctx.alone = j.inst;
    processInstance(ctx, file.els[0], j.parent, j.depth);
    return ctx.found;
  });
  const hints = hintsOf({
    markup, palette, hasDs, tagIdOf, tokens, elementPaths, sampleSkip, instSkip, tplSlotName, underOwnSlot, pairedElements,
    parseFile, loadFile, resolveSample, failingOf, judgeAlone,
    freshCaches: (files, samples) => ({ loaded: files(loaded), sources: samples(sources), rawSources: samples(rawSources) }),
    withCaches: (caches, fn) => {
      const former = [loaded, sources, rawSources];
      const where = working;
      ({ loaded, sources, rawSources } = caches);
      try { return fn(); } finally {
        [loaded, sources, rawSources] = former;
        working = where;
      }
    },
  });
  // `convert` compares the lines of `check` before and after, so it asks for no tail.
  let tails = o.command !== 'convert';

  // The conversion of copies without marks (UI-WEB-192 to UI-WEB-211) works on the same files, samples and ownership as the commands
  // above; it only needs to replace the text of a file it has marked and to forget the samples resolved from the old text.
  if (resolving) {
    return (T, els) => {
      ownMarksOfInstance = marksOwnName;
      const owner = new Int32Array(els.length);
      els.forEach((e, i) => { owner[i] = hasDs(e) ? i : (e.parent >= 0 ? owner[e.parent] : -1); });
      const file = { els, owner };
      const found = new Map();
      for (let i = 1; i < els.length; i++) {
        const e = els[i];
        // An unmarked copy and an extension are not expanded from a sample, so they get no permission (UI-WEB-662).
        if (!hasDs(e) || !e.attrs.has('data-ds-state') || (e.attrs.has('data-ds-change') && hasChange(e.attrs.get('data-ds-change')))) continue;
        for (const [k, name] of inlineNodesOf(file, i)) if (!els[k].attrs.has(markup.INLINE)) found.set(k, name);
      }
      if (found.size === 0) return { T, els };
      const added = markup.applyEdits(T, [...found].map(([k, name]) => { const at = nameEnd(T, els[k]); return { start: at, end: at, insert: ` ${markup.INLINE}="${name}"` }; }));
      return { T: added, els: markup.elements(added) };
    };
  }
  if (o.command === 'convert') {
    const files = [...shownBy.keys()].sort(cmp);
    const reset = () => { loaded.clear(); sources.clear(); rawSources.clear(); permissions.clear(); };
    const result = convertModule.convert({
      dryRun: o.dryRun, palette, files, shownBy, inScope,
      loadFile,
      // UI-WEB-613: the units of the conversion, as `during` names them; `whereOf` gives the element and state of a file.
      during, whereOf,
      on: (rel, fn) => {
        const former = note(whereOf(rel));
        const r = fn();
        working = former;
        return r;
      },
      reset,
      // A run that must write nothing ends as a usage error does: the message alone, exit 2.
      stop: (message) => new UsageError(message),
      // The failing lines of `check --release` on the tree with `texts` in place of those files, limited to the files of `only` (UI-WEB-585).
      checkTree: (texts, only) => {
        reset();
        for (const [rel, text] of during(texts, ([x]) => whereOf(x))) loaded.set(rel, parseFile(rel, text));
        probed = only;
        release = true;
        try {
          return checkAll('check', (file) => (own, e) => convertModule.sameButWhitespace(file, own, e)).found;
        } finally {
          probed = null;
          release = o.release;
        }
      },
      setText: (rel, text) => {
        const former = note(whereOf(rel));
        loaded.set(rel, parseFile(rel, text));
        working = former;
      },
      resetSources: () => { sources.clear(); rawSources.clear(); permissions.clear(); },
      resolveSample, ownedOfParent, ownedOfElement,
      parseFile, anyInline, inlineNodesOf,
      // The acceptance of an instance (UI-WEB-365): the findings `check` gives for the instance `el` of `file` and for the instances in it,
      // by the very code of the check (processInstance in the mode `check`). `tolerate` accepts a drift of insignificant whitespace only.
      checkInstance: (file, el, parent, depth, stack, lineBase, tolerate, asSource = null) => {
        const ctx = newContext(file, 'check', stack, null);
        ctx.lineBase = lineBase;
        ctx.tolerate = tolerate;
        processInstance(ctx, el, parent, depth);
        // `check` counts an unmarked copy in a fill as unmarked and says nothing, but every instance that reads a state sample refuses the sample
        // as EMBED-SOURCE-UNPARSABLE for it (EMBED-NO-STATE): in a file that is such a sample, the instance is accepted only without one (UI-WEB-365).
        if (asSource === null) return ctx.found;
        const refreshed = newContext(file, 'refresh', stack, null);
        refreshed.lineBase = lineBase;
        processInstance(refreshed, el, parent, depth);
        const noState = refreshed.found.filter((l) => l.startsWith('EMBED-NO-STATE '));
        // `asSource` is asked last: whether a sample is read costs a scan of the project, paid only for an instance that holds such a copy.
        return noState.length > 0 && asSource() ? ctx.found.concat(noState) : ctx.found;
      },
      helpers: { hasDs, tagIdOf, tokens, spanOf, removal, nameEnd, rootEdits, readMarks: readMarksOf, hasChange, markup, VOID, cmp, ATTRS, OWN_MARKS, MAX_DEPTH, MAX_SIZE, startName, endNameSpan, ownedTagsOf: tagsOf, fillRecordOf, marksSlotName },
    });
    if (!o.dryRun) for (const w of during(result.writes, (x) => whereOf(x.rel))) writeWhole(path.join(o.root, ...w.rel.split('/')), w.text);
    return { code: result.code, lines: result.lines };
  }

  // UI-WEB-390 to UI-WEB-392: `EMBED-STATE-INDISTINCT <file>:<line> <ID> <S1> <S2>`, one per pair of states of one element whose neutral
  // forms are equal, at the sample of the state that comes second, with or without an instance. A sample that cannot be a source is not
  // judged. A run costs one expansion per state: the states are grouped on the form with no owned attribute, which an indistinct pair
  // shares, and only the pairs inside a group are compared with their attributes (neutralForm).
  function stateIndistinctFindings() {
    const out = [];
    for (const [id, element] of palette) {
      if (!element.states.some((s) => typeof s.sample === 'string' && isJudged(s.sample))) continue;
      const groups = new Map();
      for (const state of during(element.states, (x) => ({ rel: typeof x.sample === 'string' ? x.sample : null, id, state: x.name }))) {
        if (typeof state.sample !== 'string') continue;
        const src = resolveSample(id, state.name, []);
        if (src.fail !== undefined) continue;
        const neutral = neutralForm(src);
        const key = neutral.form(() => false);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({ state, neutral });
      }
      for (const group of groups.values()) {
        // The form of `a` as it is compared with `b`: what `b` does not write at the same element is removed.
        const against = (a, b) => {
          const former = note({ rel: a.state.sample, id, state: a.state.name });
          const form = a.neutral.form((k, n) => b.neutral.places[k].spans.has(n));
          working = former;
          return form;
        };
        for (const j of during(group.keys(), (k) => ({ rel: group[k].state.sample, id, state: group[k].state.name }))) {
          if (j === 0) continue;
          const { state } = group[j];
          const f = loadFile(state.sample);
          const R = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
          for (let i = 0; i < j; i++) {
            if (against(group[i], group[j]) !== against(group[j], group[i])) continue;
            const line = `EMBED-STATE-INDISTINCT ${state.sample}:${markup.lineOf(f.text, R.start)} ${id} ${group[i].state.name} ${state.name}`;
            out.push(tails ? `${line}${hints.indistinct(id, group[i].state.name, state.name)}` : line);
          }
        }
      }
    }
    return out;
  }

  const { lines, failing, counts, results, closed, nodes, inline, bareCopies } = checkAll(o.command);

  // Nothing is written before every instance is judged.
  // A sample that holds a refused `data-ds-closed-slot` or `data-ds-open-slot` is left byte for byte as it is, its instances included (UI-WEB-402, UI-WEB-545).
  for (const r of during(results, (x) => whereOf(x.rel))) {
    if (closed.refused.has(r.rel) || nodes.refused.has(r.rel) || inline.refused.has(r.rel)) continue;
    writeWhole(r.abs, r.text);
    lines.push(...r.notes);
  }

  const out = [...lines].sort(cmp);
  if (failing) return { code: 1, lines: out };
  const ofBare = bareCopies.copies === 0 ? '' : `, of them ${bareCopies.copies} in ${bareCopies.files} samples that hold no mark`;
  if (isCheck) out.push(`${NAME}: OK (${counts.compared} checked, ${counts.unmarked} unmarked${ofBare})`);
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
      // UI-WEB-613: any other exception is a status of its own, one line naming what was worked on, and no line of a run's outcome.
      const where = working === null || working.rel === null ? '' : ` while working on ${working.rel}${working.id === null ? '' : ` ${working.id}`}${working.state === null ? '' : ` ${working.state}`}`;
      const message = String(e !== null && e !== undefined && e.message !== undefined ? e.message : e).replace(/[\r\n\v\f\u0085\u2028\u2029]+/g, ' ');
      process.stderr.write(`${NAME}: unexpected exception${where}: ${message}\n`);
      if (e !== null && e !== undefined && e.stack !== undefined) process.stderr.write(`${e.stack}\n`);
      process.exitCode = 3;
    }
  }
}

if (require.main === module) main();

module.exports = { refresh: run, check: run, run, parseArgs, CONFIG_REL, readMarks, sampleResolver, blockedNames, oneLine, sheetReader, hasDs, tagIdOf, ownedAttributesOf, listedRefusal };
