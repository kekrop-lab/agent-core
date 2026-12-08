### UI-WEB-295 — The extent of a shot is the union of the root's border box and the border boxes of its counted descendants, clipped to the viewport
- **kind:** req
- **depends:** UI-WEB-27, UI-WEB-296, UI-WEB-299

The extent of the root (UI-WEB-27) is the union of its border box and the border boxes of its descendants that count (UI-WEB-299), the absolutely and fixed positioned ones and the ones that overflow the root included. The box of a counted descendant is clipped as UI-WEB-299 says before the union, so a visually hidden helper parked off-screen never widens the image.
The region of UI-WEB-27 is this extent grown by 8 CSS px on every side. The rule is the same in a sample and in a story. When no counted descendant lies outside the border box of the root, the extent is that box, and the region and the image are the root's box grown by the outset, as before.
An overlay rendered outside the root (a portal into `body`, an overlay container, a drag ghost) is no descendant of the root and is not found; the manual outset of UI-WEB-296 is its remedy.

### UI-WEB-296 — A state of the passport may declare `shotOutset`, an extra outset per side that is added to the region of its sample and of its story
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-11, UI-WEB-27, UI-WEB-30, UI-WEB-267, UI-WEB-295, UI-WEB-298

The optional key `shotOutset` of a state object of the passport (UI-PAL-6) is an object with any of the sides `top`, `right`, `bottom` and `left`, each a non-negative integer in CSS px; a missing side is 0. It is added, side by side, to the region of UI-WEB-27 (the extent of UI-WEB-295 grown by the 8 CSS px), and the region stays clamped to the page. It applies to the sample and to the story of that state alike, and touches no CSS of the element.
It is read from the resolved states (UI-PAL-11), so an own state replaces an inherited one of the same name whole, its `shotOutset` included. A combination story (UI-WEB-267) takes, per side, the maximum of the `shotOutset` of the states of the combination. It is the remedy for what the extent cannot find: an overlay rendered outside the root.
What a valid `shotOutset` is, and the error for another value, is UI-WEB-298.

### UI-WEB-298 — A `shotOutset` that is not an object, names an unknown side or has a negative or non-integer side value is a usage error that names the element and the state
- **kind:** req
- **depends:** UI-WEB-30, UI-WEB-296

A `shotOutset` (UI-WEB-296) that is not an object, names a side other than `top`, `right`, `bottom` and `left`, or has a side value that is negative or not an integer is a usage error: `compare` exits 2 with one message that names the element ID, the state and the key (UI-WEB-30), and no image is compared. Such a value is never ignored or coerced.

### UI-WEB-299 — A descendant counts toward the extent only when its box has an area, it is rendered visible and it is not clipped away
- **kind:** req
- **depends:** UI-WEB-27, UI-WEB-295, UI-WEB-300

A descendant of the root counts only when its box has a non-zero area, it is rendered visible and its box, clipped as UI-WEB-300 says, is not empty. It is not rendered visible when it or any ancestor between it and the root has `display: none` or `opacity: 0`, or when its own computed `visibility` is not `visible`: `visibility` inherits, so a hidden ancestor is covered by the computed value, and a `visible` child of a hidden parent counts. The styles of the root itself are not tested, so the box of the root always counts.
A descendant clipped away entirely does not count, so a child that a clipping container hides, like a helper parked off-screen, never widens the image.

### UI-WEB-300 — The box of a counted descendant is clipped, before the union, by the ancestors on its containing-block chain whose `overflow` is not `visible`, and then to the viewport
- **kind:** req
- **depends:** UI-WEB-295, UI-WEB-299, UI-WEB-301

The box of a descendant is clipped, before the union, by an ancestor up to and including the root whose `overflow` on either axis is not `visible` (to its padding box), only when that ancestor lies on the containing-block chain of the descendant as CSS defines it, and then to the viewport. The containing block of a static, relative or sticky element is its nearest block ancestor; that of an absolute element is its nearest positioned ancestor, or a nearer ancestor that establishes a containing block (UI-WEB-301); that of a fixed element is the viewport, unless an ancestor establishes a containing block (UI-WEB-301).
An ancestor that the chain jumps over does not clip: a fixed element, and an absolute one whose containing block lies above a static ancestor with `overflow` other than `visible`, are not clipped by that ancestor.

### UI-WEB-301 — An ancestor establishes a containing block for absolute and fixed descendants when it has `transform`, `perspective`, `filter` or `backdrop-filter`, a `contain` of `layout` or `paint`, or a matching `will-change`
- **kind:** req
- **depends:** UI-WEB-295

One list serves absolute and fixed descendants. An ancestor establishes a containing block when its computed `transform`, `perspective`, `filter` or `backdrop-filter` is not `none`; when its `contain` includes `layout`, `paint`, `strict` or `content` (`size`, `inline-size` and `style` alone do not); or when its `will-change` names `transform`, `perspective`, `filter` or `backdrop-filter`.
