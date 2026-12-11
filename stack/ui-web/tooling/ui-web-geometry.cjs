// ui-web-geometry.cjs — the geometry rules that `ui-web-screenshots.cjs compare` evaluates on the DOM of every state story it renders
// (facts UI-WEB-275..280). Not a command: it is required. It owns two things: the SNAPSHOT of a page (what the renderer reads in the
// browser) and the closed LIST of rules that judge a snapshot. A rule is one module beside this file and has one fact; adding a rule is
// adding the module and one line to RULES, and nothing in the run changes. No config key, flag or variable adds a rule (UI-WEB-276).
//
// The snapshot is plain data so that a rule runs without a browser:
//   { instances: [{ id, parent, end }] }  one entry per element tagged `data-ds`, in document order. `id` is the value of the
//   attribute as written, `parent` a number that is equal for instances with one parent element, `end` the box of the end slot
//   `{left, right}` in CSS px from the left edge of the page (UI-WEB-278) or null when the instance marks none.
// The snapshot also carries `drift`, which only the SAMPLE-DRIFT judgement reads (ui-web-sample-drift.cjs, UI-WEB-305..317, where its shape is described):
// the blocks with their boxes (UI-WEB-378: that of an element with no box of its own is the union of its rendered descendants; null when it has none) and their nesting, whether the page holds a `data-ds-outlet` element (UI-WEB-375), and the scroll width of the document. No geometry rule reads it. It is a JSON text, not an object: the
// browser driver copies a returned object value by value, which on a page of hundreds of blocks cost several times the read of the page itself.
// A rule is `{name, judge(snapshot) -> [detail]}`; `judge` below turns the details into `{rule, detail}` in the order of RULES.

'use strict';

const rowEndSlot = require('./ui-web-geometry-row-end-slot.cjs');

const RULES = [rowEndSlot];

// Runs IN THE PAGE (the renderer passes it to page.evaluate), so it uses nothing of this module. UI-WEB-278: the end slot of an instance
// is the first element in document order with `data-ds-end` inside it that is not inside another tagged element; an instance whose marked
// element has no box (`display: none`) marks no end slot. `scrollX` makes the left edge that of the page, not of the viewport.
function snapshotInPage() {
  const parents = new Map();
  const instances = [];
  const all = Array.from(document.querySelectorAll('[data-ds]'));
  const indexOf = new Map(all.map((element, i) => [element, i]));
  // The boxes of the parents are read once for all the blocks they hold: a page of many sibling blocks has one parent. UI-WEB-378: an element
  // with no box of its own (`getClientRects()` is empty, as for `display: contents`) has the smallest rectangle that encloses the boxes of its
  // children, each by this same rule, so the union reaches every rendered descendant; UI-WEB-379: null when there is none, never a box at 0.
  const boxes = new Map();
  const box = (element) => {
    if (!boxes.has(element)) {
      let found = null;
      if (element.getClientRects().length > 0) {
        const r = element.getBoundingClientRect();
        found = { left: r.left + window.scrollX, right: r.right + window.scrollX };
      } else {
        for (const child of element.children) {
          const inner = box(child);
          if (inner !== null) found = found === null ? inner : { left: Math.min(found.left, inner.left), right: Math.max(found.right, inner.right) };
        }
      }
      boxes.set(element, found === null ? null : { left: found.left, right: found.right, width: found.right - found.left });
    }
    return boxes.get(element);
  };
  // The `{left, width}` of a box as the drift part carries it, or null for an element that has none (UI-WEB-379).
  const flat = (element) => {
    const b = box(element);
    return b === null ? null : { left: b.left, width: b.width };
  };
  const blocks = [];
  for (const element of all) {
    const parent = element.parentElement;
    // UI-WEB-308, UI-WEB-376: the boxes of the container and of its parent are read for an outermost block and for a block inside a `data-ds-outlet`
    // element only; the layout blocks are removed later, so any such block may turn out to be the first one that remains.
    const outer = parent === null ? null : parent.closest('[data-ds]');
    const up = outer === null ? -1 : indexOf.get(outer);
    if (!parents.has(parent)) parents.set(parent, parents.size);
    // UI-WEB-375: whether an ancestor element carries `data-ds-outlet` (the element itself does not count).
    const out = parent !== null && parent.closest('[data-ds-outlet]') !== null;
    blocks.push({
      id: element.getAttribute('data-ds'),
      parent: parents.get(parent),
      up,
      out,
      left: box(element) === null ? null : box(element).left,
      width: box(element) === null ? null : box(element).width,
      box: (up !== -1 && !out) || parent === null ? null : { container: flat(parent), area: parent.parentElement === null ? null : flat(parent.parentElement) },
    });
    const marked = Array.from(element.querySelectorAll('[data-ds-end]')).find((m) => m.closest('[data-ds]') === element);
    let end = null;
    if (marked !== undefined && marked.getClientRects().length > 0) {
      const r = marked.getBoundingClientRect();
      end = { left: r.left + window.scrollX, right: r.right + window.scrollX };
    }
    instances.push({ id: element.getAttribute('data-ds'), parent: parents.get(parent), end });
  }
  const root = document.documentElement;
  return { instances, drift: JSON.stringify({ blocks, outlet: document.querySelector('[data-ds-outlet]') !== null, scrollWidth: root.scrollWidth, clientWidth: root.clientWidth }) };
}

// The violations of a snapshot as [{rule, detail}] (UI-WEB-277).
function judge(snapshot) {
  const found = [];
  for (const rule of RULES) for (const detail of rule.judge(snapshot)) found.push({ rule: rule.name, detail });
  return found;
}

module.exports = { RULES, snapshotInPage, judge };
