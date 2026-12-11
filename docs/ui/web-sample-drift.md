### UI-WEB-305 — `compare` judges every state of a screen that has both a sample and a story for `SAMPLE-DRIFT`, and a state with only one of the two is not judged
- **kind:** req
- **depends:** UI-BRD-29, UI-ENT-3, UI-PAL-6, UI-PAL-9, UI-STP-6, UI-WEB-282, UI-WEB-286

A state of a screen (UI-ENT-3) that the run selects (UI-WEB-286) is judged when it has a sample, the file its `sample` pointer names (UI-PAL-9), and a story with the `screen` of that entity, no `ds` and that `state` (UI-BRD-29). The sample and the story of one state form one pair.
A state with a sample and no story, or a story and no sample, is not judged and gives no finding, `SAMPLE-DRIFT` or other. A layout is not judged: only the states of screens are.
The check is part of `ui-web-screenshots` and `ui-web-screenshots-release`, uses the browser those jobs already start and adds no job.

### UI-WEB-306 — A pair is compared at each width of UI-WEB-281: the story at that width, and the sample alone in a window as wide as the story's content area
- **kind:** req
- **depends:** UI-WEB-275, UI-WEB-28, UI-WEB-281, UI-WEB-282, UI-WEB-305, UI-WEB-307

At each width W of UI-WEB-281, or at the width of `viewport` without the key, the story of the pair is the render that UI-WEB-282 makes at W: its geometry snapshot (UI-WEB-275) is the one taken of that render, and it is not rendered a second time.
The sample is rendered as a page of its own, with no layout around it, in a window whose width is the border-box width of the story's content area at W (UI-WEB-307), rounded to a whole CSS px, and whose height is that of `viewport`. Its snapshot is taken of that page. So the sample and the story are compared like for like even when the layout has a sidebar. The width a finding names stays W.
The rendering is made deterministic as UI-WEB-28 says. No image of the sample or of the pair is written or compared: the check reads the snapshots only.

### UI-WEB-307 — The content area of a story is the parent element of its container, that of a sample is its window, and every x is measured from its left edge
- **kind:** req
- **depends:** UI-WEB-278, UI-WEB-308

The content area of a story page is the parent element of the container (UI-WEB-308); the content area of a sample is its window. No marker is required in a story or in a sample. A story page with no container has the window as its content area.
Every x coordinate of the check, the x of the container and the left edges of the blocks, is in CSS px from the left edge of the content area, as UI-WEB-278 measures from the left edge of the page. A width is the width of a border box in CSS px.

### UI-WEB-308 — The top-level blocks of a page are its outermost `data-ds` elements, a story without the blocks of its layout, and its container is the parent of the first
- **kind:** req
- **depends:** UI-MCK-5, UI-STP-6, UI-STP-7

A block is an element tagged with `data-ds` (UI-MCK-5). The ID of a block is its `data-ds` value without a version after `@`. The top-level blocks of a sample are its blocks that lie inside no other block, in document order.
The top-level blocks of a story are those of its page after the removal of every element whose ID is listed in the `blocks` of a slot of the layout that the screen passport names (UI-STP-6, UI-STP-7), together with its descendants. A screen whose layout is missing or unreadable keeps every outermost block.
The container of a page is the parent element of its first top-level block. A page with no top-level block has no container: its `container` is `none`, its `columns` is `count=0 left=` and its `blocks` is empty.

### UI-WEB-309 — Compared fact `container`: the outer width and the x-offset of the container
- **kind:** req
- **depends:** UI-WEB-307, UI-WEB-308, UI-WEB-313, UI-WEB-315

The outer width of the container is the width of its border box and its x-offset is the x of its left edge from the left edge of the content area (UI-WEB-307). The fact differs between the sample and the story when the widths differ by more than the tolerance of UI-WEB-313 or the x-offsets do. It is named `container` and its value is written `x=<x> width=<w>`.
A page with no container has the value `none`.

### UI-WEB-310 — Compared fact `columns`: the left edges of the top-level blocks, merged into columns
- **kind:** req
- **depends:** UI-WEB-308, UI-WEB-311, UI-WEB-313, UI-WEB-315, UI-WEB-319

The left edges are the x of the left edge of each top-level block that UI-WEB-311 keeps. The edges are merged into columns by UI-WEB-319, and the column count is the number of columns.
The fact is the ascending list of the columns. It differs when the counts differ, or when two columns at the same place in the lists differ by more than the tolerance. It is named `columns` and its value is written `count=<n> left=<x1>,<x2>,...`.

### UI-WEB-311 — A run of repeated sibling blocks is collapsed to its first block, with all it contains, before any comparison
- **kind:** req
- **depends:** UI-MCK-5, UI-WEB-308

A run is two or more blocks with one parent element and the same ID (UI-WEB-308) that follow each other among the blocks of that parent. Only the first block of a run is kept: the others and everything inside them are dropped, so a data-driven repeat, such as rows, tiles or one row per class, has the same effect whether it holds two items or two hundred.
Blocks of one ID that another block separates are not a run. The collapse applies to the top-level blocks and to every deeper level alike.

### UI-WEB-312 — Compared fact `blocks`: the ordered list of block IDs after the collapse
- **kind:** req
- **depends:** UI-WEB-308, UI-WEB-311, UI-WEB-315

The list holds the ID of every block that UI-WEB-311 keeps, at every depth, in document order. It is compared as a list, ID by ID: a block present on one side only, an extra one, or a different order differs. It is named `blocks` and its value is the IDs joined by a comma.
Text is compared by this presence only: no text content, no attribute and no block's count of repeats is read by the check.

### UI-WEB-313 — The tolerance of an x or a width is 4 CSS px and a constant of the layer
- **kind:** req
- **depends:** UI-WEB-279, UI-WEB-309, UI-WEB-310, UI-WEB-314

Two x coordinates or two widths of UI-WEB-309 and UI-WEB-310 are equal when they differ by at most 4 CSS px. It is no config key, flag or variable. It is wider than the 1 CSS px of UI-WEB-279, because a sample and a story are two renderings of one design, not two instances in one page.
The value written into a finding is the measured number, rounded to one decimal place and written without a trailing `.0`.

### UI-WEB-314 — Compared fact `overflow`: whether the page scrolls horizontally at the narrowest declared width, and no vertical position is compared
- **kind:** req
- **depends:** UI-WEB-281, UI-WEB-306, UI-WEB-313, UI-WEB-315

At the narrowest width of UI-WEB-281 only, the page overflows when its document is wider than the window by more than the tolerance of UI-WEB-313. For a story the whole story page counts, not its content area. The fact differs when one side overflows and the other does not. It is named `overflow` and its value is `yes` or `no`.
At every other width the fact is not compared. A y coordinate and a height are never compared, so a taller or shorter page is no difference.

### UI-WEB-315 — A difference is the failing finding `SAMPLE-DRIFT <path> <state>@<width> <fact> sample=<value> story=<value>`, one per differing fact
- **kind:** req
- **depends:** UI-WEB-30, UI-WEB-284, UI-WEB-309, UI-WEB-310, UI-WEB-312, UI-WEB-314

`<path>` is the entity path of the screen, `<state>@<width>` is the field of UI-WEB-284, `<fact>` is `container`, `columns`, `blocks` or `overflow`, and the two values are those the fact gives (a render failure has its own `<fact>`, `render`).
A pair that differs in several facts at one width gives one line for each, and no line when no fact differs. A line that would be printed twice is printed once. Its sort and exit are those of UI-WEB-30.

### UI-WEB-316 — A sample or a story that cannot be rendered is the finding `SAMPLE-DRIFT <path> <state>@<width> render sample=<value> story=<value>`
- **kind:** req
- **depends:** UI-WEB-305, UI-WEB-315

A pair is a render failure at a width when its sample file cannot be read or loaded, when the story does not render, or when the snapshot of either cannot be taken. The pair is then neither compared nor skipped: the one `render` line is printed, with `ok` for the side that rendered and a one-word reason (`unreadable`, `no-root` or `error`) for the side that did not.
The line is printed for the pair, once per width, whichever side failed.

### UI-WEB-317 — A `SAMPLE-DRIFT` finding fails every run, is no debt line, and adds no image to the count of the OK line
- **kind:** req
- **depends:** UI-WEB-30, UI-WEB-62, UI-WEB-290, UI-WEB-315, UI-WEB-316

The finding of UI-WEB-315 and of UI-WEB-316 is a failing finding of UI-WEB-30 with and without `--release`, in `ui-web-screenshots` and in `ui-web-screenshots-release` alike, and the exception of UI-WEB-62 does not apply to it.
The check compares snapshots and no image, so it adds nothing to the N of the line `ui-web-screenshots: OK (<N> images)`.

### UI-WEB-318 — `SAMPLE-DRIFT <path> <state>@<width> <fact> sample=<value> story=<value>` is also a finding of `compare`
- **kind:** req
- **depends:** UI-WEB-30, UI-WEB-315, UI-WEB-316

The list of findings in UI-WEB-30 is completed by `SAMPLE-DRIFT`, whose line and facts are those of UI-WEB-315 and UI-WEB-316. It is printed, sorted and counted as the findings of UI-WEB-30 are, with exit 1.

### UI-WEB-319 — The left edges of a page are merged into columns in ascending order, an edge joining the open column when it lies within 4 CSS px of that column's smallest edge
- **kind:** req
- **depends:** UI-WEB-313

The edges are sorted ascending. The first edge opens a column, and each next edge joins the open column when it exceeds the smallest edge of that column by at most the tolerance of UI-WEB-313, otherwise it opens the next column. The comparison is with the smallest edge of the column, never with the previous edge, so the edges 0, 3 and 6 give the two columns `0` and `6`, not one.
The value of a column is its smallest edge.
