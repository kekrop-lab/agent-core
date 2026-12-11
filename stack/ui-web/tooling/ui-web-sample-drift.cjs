// ui-web-sample-drift.cjs — the SAMPLE-DRIFT judgement of ui-web-screenshots.cjs (facts UI-WEB-305..317): a sample of a screen state and the story of the
// same state are compared by structure and geometry, never by pixels. Not a command: it is required. It owns the reduction of a geometry snapshot to the
// four compared facts and their comparison; the browser reads of the page are `snapshotInPage` (ui-web-geometry.cjs, the `drift` part of the snapshot) and
// `sampleSnapshot` of the renderer. Plain data in, plain data out, so that it runs without a browser.
//
// The `drift` part of a snapshot, as snapshotInPage reads it, is the JSON text of { blocks, outlet, scrollWidth, clientWidth }; `blocks` holds one entry per element tagged `data-ds`, in
// document order: { id (the attribute as written), parent (a number equal for blocks of one parent element), up (the index of the nearest block that
// contains it, else -1), out (true when an ancestor element carries `data-ds-outlet`, UI-WEB-375), left, width (its border box, CSS px from the left edge of the page; for an element with no box of its own the union of its rendered
// descendants, UI-WEB-378; both null when it has no rendered descendant either, UI-WEB-379), box }; `box` is null unless `up` is -1 or `out` is true, then it holds
// { container: {left, width} (the parent element, or null when it has no box, UI-WEB-379), area: {left, width} (the parent of the container, or null when it has
// none or no box) }; `outlet` is true when the page holds an element with `data-ds-outlet`.

'use strict';

// UI-WEB-313: two x or two widths are equal when they differ by at most this many CSS px. A constant of the layer, no config key.
const TOLERANCE_PX = 4;

const FACTS = ['container', 'columns', 'blocks', 'overflow'];

// UI-WEB-313: a measured number rounded to one decimal place, written without a trailing `.0`.
function num(v) {
  const r = Math.round(v * 10) / 10;
  return String(Object.is(r, -0) ? 0 : r);
}

// UI-WEB-308: the ID of a block is its `data-ds` value without a version after `@`.
const idOf = (raw) => String(raw).split('@')[0];

const near = (a, b) => Math.abs(a - b) <= TOLERANCE_PX;

// UI-WEB-308, UI-WEB-311, UI-WEB-376: the blocks that are kept, in document order, as indexes into `drift.blocks`: no block of the layout (`removed`, a Set of IDs, with
// all it contains), and no block of a run of repeated siblings after the first (with all it contains). When the page holds a `data-ds-outlet` element, a block
// inside one is protected: it is never of the layout and never goes with a removed block that contains it (it then counts as top-level, see `topLevel`).
function keptBlocks(drift, removed) {
  const layoutGone = [];
  const runGone = [];
  const kept = [];
  const lastOfParent = new Map();
  drift.blocks.forEach((b, i) => {
    // Without an outlet on the page `out` is ignored: every listed ID is removed wherever it stands.
    const protectedBlock = drift.outlet === true && b.out === true;
    // A block goes with the block that contains it: the container always precedes it in document order.
    layoutGone[i] = !protectedBlock && (removed.has(idOf(b.id)) || (b.up >= 0 && layoutGone[b.up]));
    runGone[i] = b.up >= 0 && runGone[b.up];
    if (!layoutGone[i] && !runGone[i]) {
      // A run is blocks of one parent element that follow each other: the previous one is the last block that parent element had so far.
      const previous = lastOfParent.get(b.parent);
      if (previous !== undefined && idOf(drift.blocks[previous].id) === idOf(b.id)) runGone[i] = true;
      else lastOfParent.set(b.parent, i);
    }
    if (!layoutGone[i] && !runGone[i]) kept.push(i);
  });
  return kept;
}

// UI-WEB-308, UI-WEB-376: the top-level blocks among the kept ones: those that no other kept block contains.
function topLevel(drift, kept) {
  const isKept = new Set(kept);
  return kept.filter((i) => {
    // The whole chain of containing blocks: a removed block (a layout block that holds the outlet) does not end the walk, a kept block above it still contains this one.
    for (let a = drift.blocks[i].up; a >= 0; a = drift.blocks[a].up) if (isKept.has(a)) return false;
    return true;
  });
}

// UI-WEB-310: the ascending left edges merged into columns; an edge joins the column when it is within the tolerance of that column's smallest edge.
function columnsOf(lefts) {
  const sorted = [...lefts].sort((a, b) => a - b);
  const columns = [];
  for (const x of sorted) {
    if (columns.length > 0 && x - columns[columns.length - 1] <= TOLERANCE_PX) continue;
    columns.push(x);
  }
  return columns;
}

// The compared facts of one page (UI-WEB-309, 310, 312, 314) and the width of its content area (UI-WEB-307). `removed` is the Set of the IDs of the blocks of the
// layout (empty for a sample); `windowWidth` the width of the window of the page; `ownArea` is true for a story, whose content area is the parent of its
// container (UI-WEB-307), false for a sample, whose content area is its window. Each fact is {value (the text of a finding), data (what is compared)}.
function describe(snapshot, removed, windowWidth, ownArea) {
  const drift = JSON.parse(snapshot.drift);
  const kept = keptBlocks(drift, removed);
  const roots = topLevel(drift, kept);
  let container = null;
  let area = { left: 0, width: windowWidth };
  if (roots.length > 0) {
    const box = drift.blocks[roots[0]].box;
    // UI-WEB-379: a box that is null has no box and no rendered descendant: the container is `none`, the content area the window.
    container = box.container;
    if (ownArea && box.area !== null) area = box.area;
  }
  // UI-WEB-379: a block with no box gives no left edge (it stays in `blocks`).
  const columns = columnsOf(roots.filter((i) => drift.blocks[i].left !== null).map((i) => drift.blocks[i].left - area.left));
  const ids = kept.map((i) => idOf(drift.blocks[i].id));
  return {
    areaWidth: Math.max(1, Math.round(area.width)),
    container: container === null ? { value: 'none', data: null } : { value: `x=${num(container.left - area.left)} width=${num(container.width)}`, data: { x: container.left - area.left, width: container.width } },
    columns: { value: `count=${columns.length} left=${columns.map(num).join(',')}`, data: columns },
    blocks: { value: ids.join(','), data: ids },
    overflow: { value: drift.scrollWidth - drift.clientWidth > TOLERANCE_PX ? 'yes' : 'no', data: null },
  };
}

// Whether the same fact of the sample and of the story differs (UI-WEB-309, 310, 312, 314).
function differs(fact, a, b) {
  if (fact === 'container') return (a.data === null) !== (b.data === null) || (a.data !== null && !(near(a.data.x, b.data.x) && near(a.data.width, b.data.width)));
  if (fact === 'columns') return a.data.length !== b.data.length || a.data.some((x, i) => !near(x, b.data[i]));
  if (fact === 'blocks') return a.data.length !== b.data.length || a.data.some((id, i) => id !== b.data[i]);
  return a.value !== b.value;
}

// UI-WEB-306: the width of the window the sample is rendered in, the border-box width of the content area of the story at the width `width`.
function windowWidth(story, removed, width) {
  return describe(story, removed, width, true).areaWidth;
}

// UI-WEB-315: the differing facts of a pair as [{fact, sample, story}], in the order of FACTS. `overflow` is compared at the narrowest width only (UI-WEB-314).
function judge({ sample, story, removed, width, narrowest }) {
  const s = describe(sample, new Set(), JSON.parse(sample.drift).clientWidth, false);
  const t = describe(story, removed, width, true);
  const out = [];
  for (const fact of FACTS) {
    if (fact === 'overflow' && !narrowest) continue;
    if (differs(fact, s[fact], t[fact])) out.push({ fact, sample: s[fact].value, story: t[fact].value });
  }
  return out;
}

module.exports = { TOLERANCE_PX, FACTS, windowWidth, judge, describe, idOf };
