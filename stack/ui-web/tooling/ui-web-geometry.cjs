// ui-web-geometry.cjs — the geometry rules that `ui-web-screenshots.cjs compare` evaluates on the DOM of every state story it renders
// (facts UI-WEB-275..280). Not a command: it is required. It owns two things: the SNAPSHOT of a page (what the renderer reads in the
// browser) and the closed LIST of rules that judge a snapshot. A rule is one module beside this file and has one fact; adding a rule is
// adding the module and one line to RULES, and nothing in the run changes. No config key, flag or variable adds a rule (UI-WEB-276).
//
// The snapshot is plain data so that a rule runs without a browser:
//   { instances: [{ id, parent, end }] }  one entry per element tagged `data-ds`, in document order. `id` is the value of the
//   attribute as written, `parent` a number that is equal for instances with one parent element, `end` the box of the end slot
//   `{left, right}` in CSS px from the left edge of the page (UI-WEB-278) or null when the instance marks none.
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
  for (const element of Array.from(document.querySelectorAll('[data-ds]'))) {
    const parent = element.parentElement;
    if (!parents.has(parent)) parents.set(parent, parents.size);
    const marked = Array.from(element.querySelectorAll('[data-ds-end]')).find((m) => m.closest('[data-ds]') === element);
    let end = null;
    if (marked !== undefined && marked.getClientRects().length > 0) {
      const box = marked.getBoundingClientRect();
      end = { left: box.left + window.scrollX, right: box.right + window.scrollX };
    }
    instances.push({ id: element.getAttribute('data-ds'), parent: parents.get(parent), end });
  }
  return { instances };
}

// The violations of a snapshot as [{rule, detail}] (UI-WEB-277).
function judge(snapshot) {
  const found = [];
  for (const rule of RULES) for (const detail of rule.judge(snapshot)) found.push({ rule: rule.name, detail });
  return found;
}

module.exports = { RULES, snapshotInPage, judge };
