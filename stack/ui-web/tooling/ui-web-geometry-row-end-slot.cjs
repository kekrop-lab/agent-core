// ui-web-geometry-row-end-slot.cjs — the geometry rule `row-end-slot` (facts UI-WEB-278..280): the end slots of sibling instances of one
// palette element stand in one column. One rule module of the list in ui-web-geometry.cjs; it reads the snapshot that module describes
// and knows nothing of the browser. Not a command: it is required.
//
// A group is the instances of one element ID (the version after `@` ignored) with one parent element that mark an end slot. A group of
// fewer than two is not judged. It is aligned when the left edges of its end slots differ by at most TOLERANCE_PX, or the right edges do.

'use strict';

// UI-WEB-279: a constant of the layer, not a config key. It absorbs the sub-pixel rounding of the layout.
const TOLERANCE_PX = 1;
// The coordinates come from floating point layout boxes: a difference of exactly TOLERANCE_PX can come out as 1.0000000000000142.
const EPSILON = 1e-6;

const name = 'row-end-slot';

// UI-MCK-5: the ID of the value of `data-ds` is what stands before the first `@`; whitespace around the whole value is ignored.
function idOf(value) {
  const v = String(value).trim();
  const at = v.indexOf('@');
  return at === -1 ? v : v.slice(0, at);
}

const spread = (xs) => Math.max(...xs) - Math.min(...xs);

// UI-WEB-280: one decimal place, no trailing `.0`. `+ 0` turns a -0 into 0.
const coordinate = (x) => String(Math.round(x * 10) / 10 + 0);

// The details of the violating groups of the snapshot, one per group, numbered from 1 in the document order of the first instance of each.
function judge(snapshot) {
  const groups = new Map();
  for (const instance of snapshot.instances) {
    if (instance.end === null || instance.end === undefined) continue;
    const id = idOf(instance.id);
    if (id === '') continue;
    const key = `${instance.parent}\0${id}`;
    if (!groups.has(key)) groups.set(key, { id, ends: [] });
    groups.get(key).ends.push(instance.end);
  }
  const details = [];
  for (const { id, ends } of groups.values()) {
    if (ends.length < 2) continue;
    const lefts = ends.map((e) => e.left);
    const rights = ends.map((e) => e.right);
    if (spread(lefts) <= TOLERANCE_PX + EPSILON || spread(rights) <= TOLERANCE_PX + EPSILON) continue;
    details.push(`${id} group=${details.length + 1} left=${lefts.map(coordinate).join(',')} right=${rights.map(coordinate).join(',')}`);
  }
  return details;
}

module.exports = { name, judge, TOLERANCE_PX };
