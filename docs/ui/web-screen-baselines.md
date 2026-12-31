### UI-WEB-281 — The optional key `screenWidths` of `.claude/ui-web.json` lists the widths at which screen and layout states are compared
- **kind:** req
- **depends:** UI-BRD-77, UI-WEB-3, UI-WEB-217, UI-WEB-282

`screenWidths` is a non-empty list of distinct positive integers, the widths in CSS pixels of the browser window in which the state stories of screens and layouts are compared (UI-WEB-282). It is read by the screenshot job only, has no default, and is separate from `boardWidths` (UI-WEB-217), which stays a view of the board.
Without the key a screen or a layout is compared at one width, the width of `viewport` (UI-WEB-3). The height of the window is that of `viewport` in every case.
A `screenWidths` of another shape (not a list, an empty list, a duplicate, or an item that is not a positive integer) is a usage error: the run exits 2 with one message that names the file and the key `screenWidths`, and writes nothing, as UI-BRD-77 says for `boardWidths`.

### UI-WEB-282 — A state story of a screen or a layout is compared, whole page, at each configured width
- **kind:** req
- **depends:** UI-BRD-29, UI-WEB-27, UI-WEB-28, UI-WEB-127, UI-WEB-275, UI-WEB-281, UI-WEB-283, UI-WEB-286, UI-WEB-292, UI-WEB-642

For every story with `screen`, no `ds` and a string `state` (UI-BRD-29) of a screen or a layout that the run selects (UI-WEB-286) and whose `state` is declared (UI-WEB-127), `compare` takes the picture of the story, rendered or kept (UI-WEB-642), at each width of UI-WEB-281 and compares the image of the whole page, from the top to the end of the document, with the baseline of UI-WEB-283.
It is no cropped element box: a screen has no tagged root, so the root, the extent and the outsets of UI-WEB-27 do not apply. The determinism and the tolerance of UI-WEB-28 apply to this image as to every other. A story is taken at every width, so the geometry rules judge it at every width (UI-WEB-275).

### UI-WEB-283 — The baseline of a screen or layout state at a width is `design/baselines/<state>@<width>.png` in its entity folder
- **kind:** req
- **depends:** UI-SCB-1, UI-SCB-2, UI-WEB-29, UI-WEB-275, UI-WEB-281, UI-WEB-282

The baseline of the state `<state>` at the window width `<width>`, in whole pixels, is `design/baselines/<state>@<width>.png` in the folder of the entity named by `screen`. It is the approved rendering of the story's own data: the layer adds no data source and renders no sample of a screen for it. The engine never writes a baseline (UI-SCB-2).
A file in that folder whose name is not the `<state>@<width>.png` of a declared state and a configured width is judged by nothing, as a baseline file of an element with no matching state is (UI-SCB-1): no finding is printed, failing or not, for a file of a state that no longer exists, of a width removed from `screenWidths`, or, without the key, of a width other than that of `viewport`. A state with no story is compared with nothing and has no `MISSING-STORY`.
A state with no baseline at a width compares no story at it (UI-WEB-29), and its story is still rendered at that width for the geometry rules (UI-WEB-275).

### UI-WEB-284 — A screen or layout comparison reports `MISSING-BASELINE` and `MISMATCH` per width, has no `STALE-BASELINE` and no debt line
- **kind:** req
- **depends:** UI-WEB-30, UI-WEB-62, UI-WEB-282, UI-WEB-283

The state field of a line is `<state>@<width>` and the entity field is the entity `path`. `MISSING-BASELINE <path> <state>@<width>` is printed for a state with a story and no baseline at that width. `MISMATCH <file> <path> <state>@<width>` is printed for each story whose image differs from the baseline at that width, `<file>` being the story file as in `NO-ROOT` and `GEOMETRY` (UI-WEB-30).
Both are failing findings of UI-WEB-30, sorted with the others, and each image compared counts in the N of its OK line. `STALE-BASELINE` is not printed for a screen or a layout, because no sample is rendered to compare with.
The exception of UI-WEB-62 does not apply to a screen or a layout, so these findings fail the merge request run and the release run alike.

### UI-WEB-285 — `compare` writes the proposed baseline of a screen or layout state as `<path>/<state>@<width>.png`, and a baseline change needs the look record
- **kind:** req
- **depends:** UI-SCB-2, UI-SCB-4, UI-WEB-283, UI-WEB-284, UI-WEB-642

`compare` writes into `--out` the proposed baseline `<path>/<state>@<width>.png` of each story it rendered, or took from the store (UI-WEB-642), at a width, `<path>` being the entity path (UI-SCB-2), and the difference image of each `MISMATCH`. It still refuses an `--out` inside any `design/baselines` folder.
The Designer commits a proposed baseline as `design/baselines/<state>@<width>.png` of the entity folder (UI-WEB-283). Every file under `design/baselines/` of the entity is a baseline of UI-SCB-4, so adding or changing one needs the Architect's "look accepted" record.

### UI-WEB-286 — A merge request run selects a screen or a layout whose own files changed or that uses an element of the run
- **kind:** req
- **depends:** UI-BRD-8, UI-ENT-3, UI-SCB-3, UI-SCK-2, UI-STP-6, UI-WEB-31, UI-SCK-43, UI-WEB-39, UI-WEB-287, UI-WEB-699

A screen or a layout (UI-ENT-3) is selected when a file is added, changed, deleted or renamed in its entity folder, its `design/` subfolder and baselines included. It is also selected when it uses an element of the run (UI-WEB-31), directly or through any chain of `uses` of the composition record (UI-SCK-2), so a screen that uses a block that uses the element is selected too (with no composition adapter, UI-SCK-43 applies instead); "used in" of UI-BRD-8 is the inverse of that relation.
A changed `.claude/ui-web.json` selects every screen and layout, as it selects every element (UI-WEB-39), but for the change of UI-WEB-699. A path in the `design/` subfolder of a screen or a layout still selects no element (UI-SCB-3).
A selected layout also selects every screen that names it in `layout` (UI-STP-6), because a screen story renders the screen inside its layout. A changed screen selects no layout (UI-WEB-287).

### UI-WEB-287 — The release run and a full run select every screen and layout, and a changed screen selects no layout
- **kind:** req
- **depends:** UI-SCK-2, UI-WEB-34, UI-WEB-286, UI-AFF-39

`select` with `--full`, and a `full run` verdict, select every screen and layout, and `ui-web-screenshots-release` (UI-WEB-34) compares every one of them in every run.
A layout is not selected by the change of one of its screens, because the slot of a layout is no use (UI-SCK-2); the selection of a screen by its layout is that of UI-WEB-286. This is about the slot: a layout whose code imports a changed file of a screen is selected by UI-AFF-39.

### UI-WEB-288 — The job runs when a screen or a layout file changes, and a run ends at once only with no element and no screen or layout selected
- **kind:** req
- **depends:** UI-WEB-32, UI-WEB-67, UI-WEB-139, UI-WEB-286, UI-WEB-653

The input list of the fragment of `ui-web-screenshots` (UI-WEB-67) holds the entity folders of screens and layouts as it holds those of elements, so a merge request that changes only a file of a screen starts the job. `select` prints the screens and layouts of the run next to the elements, and the end before the Storybook build of UI-WEB-32 applies only when the run has neither an element nor a screen or a layout. A run that selected some and has nothing to render can end before the build too (UI-WEB-653).
The on-demand job names elements and compares no screen or layout (UI-WEB-139).

### UI-WEB-289 — The comparison of screens and layouts has no cut: every selected screen is rendered at every configured width
- **kind:** info
- **depends:** UI-WEB-33, UI-WEB-34, UI-WEB-281, UI-WEB-282, UI-WEB-286

The time the screen comparison adds to `ui-web-screenshots` and `ui-web-screenshots-release` grows with the number of selected state stories times the number of widths of UI-WEB-281. The layer sets no limit, no sampling and no cap on widths or screens to hold the job to a bound; a project that finds the job too slow chooses fewer widths in `screenWidths`.

### UI-WEB-291 — An unreadable web config, a key outside the nine or a value of the wrong type or shape is a usage error
- **kind:** req
- **depends:** UI-WEB-3

An unreadable file, a key other than the nine of UI-WEB-3 or a value of the wrong type or shape (a tolerance out of range too) is a usage error: exit 2 with one message naming the key; so is `embedCleanup`.

### UI-WEB-292 — The screenshot job reads the `ds`, `screen` and `state` of all stories in one call to the Storybook preview on one page, and opens no story to find the state stories
- **kind:** req
- **depends:** UI-BRD-24, UI-WEB-34, UI-WEB-123, UI-WEB-126, UI-WEB-282, UI-WEB-286, UI-WEB-653, UI-WEB-685

When a building run needs the parameters of the stories (UI-WEB-126, UI-WEB-282), `compare` reads the `ds`, `screen` and `state` parameters of every story entry of the built Storybook's `index.json` in one call to the preview of Storybook, `window.__STORYBOOK_PREVIEW__.extract({ includeDocsOnly: true })` on the `iframe.html` of the build (Storybook 10.x), on one page of the browser it already starts, and navigates to no story for it. A story with `ds` is an element story and a story with `screen`, no `ds` and a string `state` is a state story, as UI-BRD-24 reads them.
The merge request run and the release run (UI-WEB-34) use this one lookup. The stories found, the screens and layouts compared and the findings are the same as when each story is opened and its body read (UI-WEB-123).
A failure of the call itself, or a preview without it, gives a lookup that opens every story and says so; an opened story that does not load in the preview fails the run like one that does not render.

### UI-WEB-293 — Where the one call of UI-WEB-292 is unavailable or fails, the job opens every story and prints one line saying so
- **kind:** req
- **depends:** UI-BRD-24, UI-WEB-292, UI-WEB-297, UI-WEB-686

When the preview of the Storybook version of the build offers no call of UI-WEB-292, or the call itself fails, `compare` finds the state stories by opening every story entry of the build's `index.json` and reading its body as UI-BRD-24 reads it, in byte order of the story id. It filters no story by the text of its story file, so the stories found, the screens and layouts compared and the findings are those of UI-WEB-292, but for those of a story that does not open in time (UI-WEB-686). A preview whose object is absent within the bound of UI-WEB-297 is such a preview, and the lookup that opens every story follows at once.
Before it opens the first story it writes one line `ui-web-screenshots: slow story lookup, every story is opened: <reason>` to standard error, with the cause as `<reason>`, and nothing else about it; a run that uses the one call writes no such line.

### UI-WEB-294 — The lookup of the state stories takes at most 5 s on a Storybook of about 870 stories, and at most about 2 minutes on one of about 8700
- **kind:** info
- **depends:** UI-WEB-289, UI-WEB-292

These are the targets for the time of the lookup of UI-WEB-292; the lookup that opens every story, after a failed call, is held to no target. They are measured on a generated Storybook of each size in which about a fiftieth of the story files hold stories of screens and layouts. The layer sets no cut, sampling or cap to meet a target (UI-WEB-289).

### UI-WEB-297 — The one call of UI-WEB-292 waits at most 5 s after the load event of the preview page for the Storybook preview object, and a build without the object falls back at once
- **kind:** req
- **depends:** UI-BRD-24, UI-BRD-48, UI-WEB-292, UI-WEB-293

The lookup of UI-WEB-292, in the screenshot job and in the board (UI-BRD-24), waits for `window.__STORYBOOK_PREVIEW__` on the `iframe.html` page of the build for at most 5 s after the load event of that page. The 5 s is a fixed constant of the layer and no config key. When the object does not exist by then, the lookup is unavailable (UI-WEB-293): the lookup that opens every story follows at once, after the stderr line of UI-WEB-293 (for the board, the line of UI-BRD-24) that gives the absence of the object as its reason.
Once the object exists, the waits that remain, for the call of UI-WEB-292 to be offered and for the stories of the preview, keep the bound of one story, 60 s, as a story opened by UI-BRD-48 does, so a slow preview that has the object is not cut short. The lookup on a Storybook of version 10.x, whose preview has the object, is unchanged.

### UI-WEB-617 — The web `select` adds the screens and layouts the verdict names
- **kind:** req
- **depends:** UI-AFF-37, UI-WEB-286

`select --target` of the web layer takes every screen and layout in the `screens` of the verdict (UI-AFF-37) as selected, besides those of UI-WEB-286. An entry adds no element. A layout taken so also selects every screen that names it, as UI-WEB-286 says for a selected layout.
A run whose verdict holds screens and no component therefore prints `screen` and `layout` lines and is not skipped.
