### UI-BRD-1 — `ui-board.cjs build` builds one static board of the UI entities into a directory
- **kind:** req
- **depends:** UI-LAY-3, UI-ENT-1, UI-SCK-1, UI-BRD-12, UI-BRD-32, UI-BRD-33, UI-BRD-34, UI-BRD-35, UI-BRD-44, UI-BRD-45, UI-BRD-77

The layer ships `.claude/stack/ui/tooling/ui-board.cjs`, a Node-core-only script with the command `build` and the options `--root <dir>` (default: the current directory), `--out <dir>` (default `ui-board`, relative to the root), `--storybook <dir>` (UI-BRD-12) and `--build-time <time>` (UI-BRD-45).
It reads the entities and what each is built from through `ui-composition.cjs` (UI-SCK-1), reads no config file except the `viewport` keys of UI-BRD-33 and the `boardWidths` keys of UI-BRD-77, and writes only below the output directory, apart from the fetch of UI-BRD-44. It needs no dependency to install and, apart from that fetch, no network, and no browser or Playwright except to find the stories of web states, which the image of UI-BRD-34 carries.

### UI-BRD-85 — The board is one tree of static files that opens from `file://`, and every page carries the page script, with `boardWidths` also the width script
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-32, UI-BRD-35, UI-BRD-81

The board is one tree of static files that opens from `file://`: every page carries the one page script of the board (UI-BRD-32) and, a page of a platform with `boardWidths`, also the width script (UI-BRD-81), a web state page carries the reporter of UI-BRD-35, and no page loads a resource over the network.

### UI-BRD-2 — The output directory is emptied and rewritten only when the script made it, and `--out` never lies inside an entity folder
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-3, UI-ENT-1, UI-ENT-7, UI-SCB-2

A build writes the marker file `.ui-board` in the output directory. When the directory exists, is not empty and holds no marker, the run refuses it with exit 2 and writes nothing; when it holds the marker, the build removes the directory's content and writes the board afresh, so a removed entity leaves no page behind. The discovery skips every directory that holds the marker (UI-ENT-7), so an earlier board inside the root is never read as entities, and a second build, `--changes` included, into the same `--out` inside the root succeeds; no build refuses an `--out` for holding an earlier board.
`--out` inside the folder of an entity, that is a path that is or lies below a folder holding a passport (UI-ENT-1), is exit 2 too: the board is never written into the sources, and so never into a `design/baselines` folder (UI-SCB-2).

### UI-BRD-3 — `build` exits 0 with one last line, and exits 2 on a usage error
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-2, UI-BRD-5, UI-BRD-11, UI-BRD-12, UI-BRD-22, UI-BRD-23, UI-BRD-27, UI-BRD-34, UI-BRD-36, UI-BRD-46, UI-ENT-4, UI-ENT-6

Exit 0: the board is written. The last line on standard output is `ui-board: wrote <n> entities`, with `<n>` the number of entity pages (UI-BRD-5). A problem of the discovery (UI-ENT-4) does not stop the build: its entity gets a page that names the problem (UI-BRD-11), and one line `ui-board: <passport path>: [<code>] <reason>` per problem comes before the last line, in the order of UI-ENT-4.
Exit 2, with one message on standard error and nothing written: an unknown command or option, a `--root` that is not a directory, an `--out` that UI-BRD-2 refuses, a React Native state with no `--storybook` or with no story in it (UI-BRD-12), a composed story missing from it (one message naming the story and the `.ui-board-samples` entry, UI-BRD-22), a config file that UI-BRD-36 refuses, a `--storybook` UI-BRD-27 refuses, a browser or story failure of UI-BRD-34, or a directory of the old layout under the root (UI-ENT-6); UI-BRD-46 adds two causes.

### UI-BRD-23 — A layout sample without exactly one slot marker adds a line before the last line, and the board never exits 1
- **kind:** info
- **depends:** UI-BRD-3, UI-BRD-14, UI-ENT-4

The line of UI-BRD-14 for a layout sample without exactly one slot marker comes before the last line of UI-BRD-3, after the lines for the problems of the discovery, and is no problem of the discovery (UI-ENT-4).
The script has no exit 1: whether a broken entity fails a pipeline is the structure check's, not the board's.

### UI-BRD-4 — The board is never committed, and the consumer keeps its output directory out of git
- **kind:** info
- **depends:** UI-BRD-1, UI-BRD-2

The layer ships no ignore template. A consumer lists the output directory it builds into (`ui-board/` by default) in its own `.gitignore`.
The board is generated from the entity folders and passports alone, so a committed copy would only drift from them.

### UI-BRD-5 — The board is `index.html`, one page per entity and the copied design files
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-6, UI-BRD-7, UI-BRD-35, UI-BRD-42, UI-BRD-45, UI-BRD-90, UI-ENT-3, UI-STR-9

`index.html` is the board's first page, except in a build with `--changes`, where it is the changes page (UI-BRD-90): the link to the delta page (UI-BRD-42), the tree of UI-BRD-6 and the count of entities of each level. The page of an entity is `entities/<entity path>.html`, with the `path` of the discovery entry (UI-ENT-3). Every page, of a web entity and of a React Native one alike, is made by one page shell: the whole tree on its left and the entity on its right (UI-BRD-7), and the build time (UI-BRD-45).
The files a sample reads are copied byte for byte, except that a web sample gets the reporter of UI-BRD-35, at their repository paths, below `files/`: the `design/` subfolder of every entity and the `design` folder directly under the root (UI-STR-9), without any `baselines` folder. A sample link to a file outside these is not followed by the board.

### UI-BRD-6 — The tree groups base elements by group, blocks by domain and screens by layout
- **kind:** req
- **depends:** UI-BRD-5, UI-BRD-32, UI-ENT-2, UI-ENT-4, UI-STR-10, UI-STP-6

The tree is a column of its own on the left of every page: it stays in view while the entity on the right scrolls, and it scrolls by itself when it is longer than the window (UI-BRD-32).
The tree has three branches in this order: base elements, blocks and screens. Under `base` and `blocks` an entity stands under the `group` of the discovery entry (UI-ENT-2, UI-STR-10); a block with no group stands under the name of its feature, which the path gives.
Under `screens` a screen stands under the layout its passport names in `layout` (UI-STP-6), and the layout itself is the first line of its branch. A screen whose `layout` names no layout entity stands under that name with the mark `missing layout`.
An entry with no level of the four, which only an entry with a problem can be (UI-ENT-4), stands in a fourth branch `unplaced`.
Names are sorted in byte order at every depth, and each leaf is a link to the page of the entity.

### UI-BRD-7 — An entity page shows one entity, its states, and on a web element or block its combinations, as a switcher at the top and the selected one in place
- **kind:** req
- **depends:** UI-BRD-5, UI-BRD-10, UI-BRD-35, UI-BRD-86, UI-BRD-87, UI-ENT-3, UI-STP-11

The page shows one entity. At its top is a switcher with one button per state of the resolved `states` of the entry (UI-ENT-3), in the passport order, each named by its state; the first state is selected when the page opens. A web base element or block has after them one button per combination its stories name (UI-BRD-86). The page also states the level, the group, the route of a screen and the `id` of a base element or a block.
Only the selected state is shown, in place below the switcher, as the state's preview (UI-BRD-10) or the combination's (UI-BRD-87), so a state inherited through `extends` shows the preview of the entity it comes from. Choosing another state replaces the shown one and does not scroll the page.
A state frame takes the height of its content and has no scrollbar of its own, over http and from `file://` alike, by the report of its page (UI-BRD-35). A state is previewed once, whatever the number of its links.

### UI-BRD-8 — "Built from" lists what the template uses, and "used in" lists the entities whose template uses this one
- **kind:** req
- **depends:** UI-BRD-5, UI-SCK-1, UI-SCK-2, UI-STP-6, UI-STP-7

"Built from" is the `uses` list of the composition record (UI-SCK-2) of the entity, "used in" is its inverse over all entities; each line is a link to the page of the other entity with its level, both sorted by path. Neither reads the `builtFrom` of a passport, so a passport that disagrees with its template is shown as the template says.
A layout holds its screens through a slot and not through a use (UI-SCK-2), so the screens that name it in `layout` (UI-STP-6) are listed in its "used in" as the screens of the layout, and the layout in the "used in" of a screen. A list with no line shows `none`.

### UI-BRD-9 — The platform of an entity follows from its samples, never from a setting
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-10, UI-BRD-12, UI-SCK-1, UI-STP-11

A state whose sample file ends in `.html` is a web state (UI-BRD-10) and one that ends in `.sample.tsx` a React Native state (UI-BRD-12). The sample file alone decides the platform, also when a web state is shown from a story and not from its sample. A sample with another extension gets the line `no preview for this file kind` with a link to the copied file, and never stops the build.
A root may hold both kinds, as for the composition adapters (UI-SCK-1).

### UI-BRD-10 — A web state is the render of its component's story in the built Storybook, in a frame, and the board has no renderer of its own
- **kind:** req
- **depends:** UI-BRD-5, UI-BRD-9, UI-BRD-24, UI-BRD-25, UI-BRD-26, UI-BRD-27, UI-BRD-35, UI-BRD-37, UI-BRD-87, UI-BRD-99, UI-STP-11, UI-WEB-18

The preview of a web state that has a story (UI-BRD-24) is a frame onto the story page of the copied Storybook (UI-BRD-27), the page that `ui-web-renderer.cjs` opens for the screenshot comparison, so the board shows the render of the component and not a hand-written sample. The board never draws a story into an image and never rewrites the story's markup.
The frame loads that page when it is first shown, not when the board page opens (UI-BRD-99). The frame takes the height of its content by the report of its page (UI-BRD-35): a story page reports through the shipped preview template (UI-BRD-37), a sample page through the reporter the board adds.
A web state with no story shows its sample with a marker (UI-BRD-25), and the sample stays reachable as a second view of every web state (UI-BRD-26). A combination is previewed by UI-BRD-87.

### UI-BRD-11 — An entity with a problem is listed with the problem and no preview, and a sample that is not copied shows `sample missing`
- **kind:** req
- **depends:** UI-BRD-3, UI-BRD-5, UI-BRD-7, UI-BRD-10, UI-ENT-3, UI-ENT-4, UI-STP-8

An entry that has a problem (UI-ENT-4) has its page and its tree line, marked with the problem code, and the page lists each `{code, reason}` where the states would stand. Its resolved keys are null (UI-ENT-3), so it shows no state and no preview.
An entity with no problem always has a resolved state, since the passport check leaves none without one (UI-STP-8). A state whose sample is not among the copied files of UI-BRD-5, for example a sample outside the `design/` subfolders and the root `design` folder, shows `sample missing` with the pointer as written in the place of the sample view. A web state with a story still shows its story, and a state with no story and no copied sample has no preview at all.

### UI-BRD-12 — A React Native state is the story of its sample in the consumer's built Storybook, which `--storybook` names
- **kind:** req
- **depends:** UI-BRD-3, UI-BRD-5, UI-BRD-9, UI-BRD-15, UI-RN-16, UI-RN-17

The preview of a React Native state is a frame onto the story of its `*.sample.tsx` in the Storybook that the consumer built with react-native-web (UI-RN-17), found by the story name rule of `ui-rn-renderer.cjs` (the sample's repository path as the name of the story), so the board reuses that lookup and draws nothing itself. The stories of the samples of base elements and blocks are those of `.ui-rn-samples`; those of screens and layouts are plain stories of `.ui-board-samples` that `ui-board.cjs stories` writes (UI-BRD-15), so the screenshot jobs never read a screen or layout sample.
`--storybook <dir>` is the directory of that build; the board copies it below `storybook/` and the frames point into the copy. A React Native state when no `--storybook` is given, or when the build has no story of the sample, is exit 2 with the sample's path on standard error.

### UI-BRD-13 — A screen is shown inside its layout, in the first state of the layout
- **kind:** req
- **depends:** UI-BRD-7, UI-BRD-10, UI-BRD-14, UI-BRD-15, UI-BRD-28, UI-STP-6, UI-STP-7

On the page of a screen the selected state (UI-BRD-7) is previewed inside the layout its passport names (UI-STP-6), in the first resolved state of that layout (UI-STP-7). The page of a layout previews its selected state alone, with its slot for screens empty.
A screen state is previewed alone with the line `no layout` when its layout is missing, when its layout has no resolved state, when the layout's first-state sample file is missing, or when the kinds of the two samples differ (a web one and a React Native one). The wrapping is built by UI-BRD-14 for a pair of web states and by UI-BRD-15 for a pair of React Native states.
A web screen state that has a story is shown by that story instead (UI-BRD-28); these rules then apply to its sample view and to a state with no story.

### UI-BRD-14 — A web layout sample marks its slot for screens with `data-ui-slot`, and the board puts the screen's frame in that element
- **kind:** req
- **depends:** UI-BRD-10, UI-BRD-13, UI-STP-7

The slot for screens is the slot of the layout passport whose `blocks` is empty (UI-STP-7). The layout sample carries the attribute `data-ui-slot="<slot name>"` on exactly one element, which the board finds by its start tag and its end tag.
For each state of the screen the board writes `composed/<screen path>/<state>.html`: the layout sample with the content of the marked element replaced by a frame onto the copied screen sample, and a `<base>` element so that the relative links of the layout sample still reach the copied files.
A layout sample with no marker, or with two, shows the layout state and the screen state side by side with the line `no slot marker`, and the build prints before its last line the line `ui-board: <layout path>: [slot-marker] <n> data-ui-slot markers in <sample file>, expected one`, with the layout's entity path and `<n>` the count found.

### UI-BRD-24 — The story of a web state is found as the screenshot job finds it: the board reads the `ds`, `screen` and `state` of every story of the built Storybook with one call to the Storybook preview
- **kind:** req
- **depends:** UI-BRD-7, UI-BRD-10, UI-BRD-16, UI-BRD-25, UI-BRD-27, UI-BRD-29, UI-BRD-34, UI-BRD-48, UI-BRD-52, UI-BRD-56, UI-BRD-103, UI-ENT-3, UI-WEB-18, UI-WEB-123, UI-WEB-292, UI-WEB-293, UI-WEB-297

Given `--storybook` and a web state with a story to look up (UI-BRD-52), the board reads `ds`, `screen` and `state` of every story entry of `index.json` with the one call of UI-WEB-292 (`window.__STORYBOOK_PREVIEW__.extract({ includeDocsOnly: true })`), opening no story. Where it is unavailable or fails (UI-WEB-293), the board opens stories as UI-BRD-48 says, after one stderr line `ui-board: slow story lookup, every story is opened: <reason>`; the call writes none. No `ds` and no `screen`: no state story. A preview with no object gives that fallback at once: UI-WEB-297.
The story a state looks for is given by UI-BRD-103. The first story by id in byte order wins. A story with both `ds` and `screen` is an element story; its `screen` is ignored. No story, or no `--storybook`: UI-BRD-25. Browser values, cache, failures: UI-BRD-56.

### UI-BRD-103 — The story of a base element's, a block's, a screen's or a layout's state carries the entity's `id` or `path` and the state name in its `ds`, `screen` and `state`
- **kind:** req
- **depends:** UI-BRD-7, UI-BRD-24, UI-BRD-29, UI-ENT-3, UI-WEB-18

The story of a base element's or a block's state has `ds` equal to its `id` and `state` the state name (UI-WEB-18); that of a screen's or a layout's has `screen` equal to its `path` (UI-ENT-3) and the `state` (UI-BRD-29), both from the entity the sample comes from (UI-BRD-7). Of the stories that carry them, the one found for the state is chosen as UI-BRD-24 says.

### UI-BRD-48 — The lookup of UI-BRD-24 settles nothing: the one call navigates to no story, and a story opened by the fallback is waited for until it has rendered and never for fonts, images or a quiet DOM
- **kind:** req
- **depends:** UI-BRD-16, UI-BRD-24, UI-BRD-34, UI-WEB-33, UI-WEB-65, UI-WEB-123, UI-WEB-292

The one call of UI-WEB-292 renders no story, so a story that fails to render is not detected by it (its frame shows the failure to whoever opens it); the screenshot jobs render the stories they judge and fail on such a story (UI-WEB-292, UI-WEB-33). The fallback of UI-BRD-24 opens each story entry through `ui-web-renderer.cjs`, once, in byte order of the story id, and reads `data-ui-web-ds`, `data-ui-web-screen` and `data-ui-web-state` of its body (UI-WEB-123). It waits for the render marker of Storybook and for content in the element Storybook mounts the story into (the story container, not the `ds`-tagged element of UI-WEB-65), never for fonts, images, a quiet DOM or the load event. The marker alone is not enough: Storybook can show it before the decorators that set the three attributes have run. A container with no content within the bound of UI-BRD-34 is exit 2, never a story with no parameters, so it never becomes a mockup. Either lookup gives the same story map, as before.

### UI-BRD-29 — A screen or a layout gets a story of its own by naming its entity `path` as the `screen` parameter of the story
- **kind:** info
- **depends:** UI-BRD-24, UI-BRD-25, UI-WEB-18, UI-WEB-123, UI-WEB-125, UI-WEB-275, UI-WEB-281, UI-WEB-282

For a base element or a block the story parameters of UI-WEB-18 are all the board needs, so a consumer does nothing for them. A screen or a layout has no element ID: a consumer that wants one of its states rendered from a story sets in that story's parameters `screen` to the entity's `path` and `state` to the state name, which the preview template copies to the body (UI-WEB-123). `ds` is not used for it.
A story with `screen` and no `ds` is no element story, so the accessibility jobs never see it; the screenshot job reads it for the check of UI-WEB-125, judges its rendered page by the geometry rules of UI-WEB-275 and compares its whole page with a baseline of the entity at each width of UI-WEB-281, as UI-WEB-282 says. Without it the state shows its sample with the line of UI-BRD-25.

### UI-BRD-34 — Finding stories needs the browser of `UI_WEB_IMAGE`; a browser that cannot start and, in the fallback lookup, a story that does not render are exit 2
- **kind:** req
- **depends:** UI-BRD-3, UI-BRD-24, UI-BRD-48, UI-WEB-35, UI-WEB-65, UI-WEB-685

The browser starts only when `--storybook` is given and the root has a web state; a board with no web state, or with no `--storybook`, stays browserless. The image `UI_WEB_IMAGE` carries it.
A browser that cannot start, or, in the fallback lookup of UI-BRD-24 (the one call renders no story, UI-BRD-48), a story that Storybook reports as failed to render or that shows neither its content nor an error within the renderer's own bound (a bound on the render of the story, not on the settling of fonts, images or the DOM, which this lookup does not wait for), is exit 2 with one message on standard error naming the story id, and nothing is written. The screenshot job fails its run in these cases as well, with exit 1, which the board does not have (UI-BRD-3), save for a story not opened in time (UI-WEB-685).
The board waits for no root element: a story whose root is absent (`NO-ROOT`, UI-WEB-65) is still the story of its state, and judging it is the screenshot job's.

### UI-BRD-27 — `--storybook` names the consumer's built Storybook for both platforms, and the board copies it below `storybook/`
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-3, UI-BRD-12, UI-BRD-24, UI-BRD-34

`--storybook <dir>` is the directory of the build; the board copies it below `storybook/` and every frame onto a story is `storybook/iframe.html?id=<story id>&viewMode=story`, the page `ui-web-renderer.cjs` and `ui-rn-renderer.cjs` open. A `--storybook` that is no directory, or whose build has no readable `index.json`, is exit 2 with one message on standard error.
A React Native state follows UI-BRD-12. A web state is found by UI-BRD-24, and a web state with no story, or a run with no `--storybook`, is never an error; a browser that fails is UI-BRD-34's.

### UI-BRD-28 — A web screen state with a story is previewed by that story, which shows the screen inside its layout, and a layout state by its own story
- **kind:** req
- **depends:** UI-BRD-13, UI-BRD-14, UI-BRD-24, UI-BRD-25, UI-BRD-26

A web screen state that has a story (UI-BRD-24, keyed by the screen's `path`) is previewed by that story as it is: the story renders the screen inside its layout as the application mounts it, so the board wraps nothing and picks no layout state. A layout state has its own story keyed by the layout's `path`, with the slot empty as that story renders it. A story that shows the screen without its layout shows it so; the board does not repair it.
The sample composed in the layout by UI-BRD-14 is the sample view of a screen state (UI-BRD-26) and the preview of a screen state with no story (UI-BRD-25).

### UI-BRD-25 — A web state with no story shows its sample with the visible line `mockup, no component yet`
- **kind:** req
- **depends:** UI-BRD-10, UI-BRD-11, UI-BRD-14, UI-BRD-24, UI-BRD-86

The preview of a web state with no story (UI-BRD-24), for a design-first entity whose component is not written yet, is its sample in a frame, as the sample of a screen is composed in its layout (UI-BRD-14), with the line `mockup, no component yet` above the frame. The line is on the page's own markup and not in the sample, which the board never rewrites.
A state with a story has no such line, and a combination, which is listed only because a story names it (UI-BRD-86), never has it. A state whose sample is not copied shows `sample missing` (UI-BRD-11) and no frame.

### UI-BRD-26 — The sample of a web state stays a second view beside its rendered state, and nothing compares the two
- **kind:** req
- **depends:** UI-BRD-7, UI-BRD-10, UI-BRD-11, UI-BRD-14, UI-BRD-24, UI-BRD-25, UI-BRD-35, UI-BRD-88

Every web state with a story has two views, the rendered story (UI-BRD-10) first and the sample view second, both in the place of the selected state of UI-BRD-7: a frame onto the copied HTML sample, and for a screen the sample composed in its layout (UI-BRD-14). A state with no story has only the sample view, which is its preview (UI-BRD-25). The sample view of a combination is its composed sample: UI-BRD-88.
The sample is drawn by the viewer's browser from the same stylesheets and files as the screenshot comparison reads. A sample that links the generated `<name>.inline.css` copy shows the icons it shows in a mockup, since the copy is one of the copied files; the board builds no copy itself.
The board draws no sample into an image, rewrites no sample markup apart from the reporter of UI-BRD-35, and does not compare the two views: no difference image and no finding. A mismatch is for the reader's eye.

### UI-BRD-15 — A React Native screen in a layout is a story written by `ui-board.cjs stories`, which renders the screen's sample as the layout sample's `children`
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-3, UI-BRD-12, UI-BRD-13, UI-BRD-22, UI-RN-16, UI-RN-17

`node .claude/stack/ui/tooling/ui-board.cjs [--root <dir>] stories` writes `.ui-board-samples/composed.stories.tsx`, one story per state of every screen with a layout, named `<screen path>#<state>`, whose body is the layout's first-state sample with the screen's sample as its `children`. The same command writes, in the same directory, a plain story per React Native sample of a screen and of a layout, named by the sample's repository path (UI-BRD-12). The directory is generated and never committed.
A layout sample may take an optional `children` prop and render it at the place of the screen slot; a sample that renders none shows the layout without the screen. Exit 0 with `ui-board: wrote <n> stories`, `<n>` counting every story written; exit 2 on a usage error as UI-BRD-3 says. The consumer's step for the directory is UI-BRD-22.

### UI-BRD-22 — The consumer lists `.ui-board-samples` in the `stories` of its Storybook
- **kind:** info
- **depends:** UI-BRD-3, UI-BRD-12, UI-BRD-15, UI-RN-17

Adoption step: the consumer adds the directory `.ui-board-samples` to the `stories` of its own Storybook main configuration, as the layer's template lists `.ui-rn-samples` (UI-RN-17). The layer's template is not changed for it.
Without the entry the stories of UI-BRD-15 are missing from the build, and `build --storybook` ends as UI-BRD-3 says.

### UI-BRD-16 — Two builds of the same input give byte-identical HTML
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-5, UI-BRD-7, UI-BRD-14, UI-BRD-32, UI-BRD-33, UI-BRD-35, UI-BRD-45, UI-BRD-47, UI-BRD-81

The input is stated by UI-BRD-47.
Every page and every composed page carries no time other than the build time of UI-BRD-45, no host or absolute path, no random value and no build number, and uses LF line ends; every list is sorted in byte order, as the other scripts of the layer sort theirs, and a sibling follows the order of the passport only where UI-BRD-7 says so.
The client-side state of UI-BRD-32 and UI-BRD-33 (tree scroll offset, selected state, selected width) lives in the page script and, for the width where the platform has `boardWidths`, in the width script (UI-BRD-81), and is never written into the HTML, which holds only the initial selection.
The copied files are byte copies, a web sample with the same reporter bytes of UI-BRD-35 added, so the whole output tree, the marker file included, is identical for the same input tree; a copied Storybook build is the consumer's own and is not claimed identical.

### UI-BRD-17 — The CI job `ui-web-board` builds the board from the consumer's Storybook on merge request and default-branch pipelines and exposes it on the merge request
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-2, UI-BRD-18, UI-BRD-20, UI-BRD-27, UI-BRD-30, UI-BRD-50, UI-BRD-74, UI-BRD-76, UI-BRD-95, UI-LAY-3, UI-WEB-35

`.claude/stack/ui-web/ci/ui-web-board.yml` defines `ui-web-board` in the `verify` stage on the image of the screenshot jobs, `UI_WEB_IMAGE` (UI-WEB-35), interruptible. After the steps of UI-BRD-30, or on a push to the default branch the artifact of UI-BRD-50, it runs `node .claude/stack/ui/tooling/ui-board.cjs build --storybook storybook-static` from the repository root, with the `--build-time` of UI-BRD-74. The job belongs to the web layer, so a project that selects the React Native layer and not the web layer never receives it; no rule of the job looks at the files of the tree to tell the platforms apart.
It publishes the output directory as a job artifact with `expose_as`, so GitLab lists the board among the merge request's job artifacts; the board's `index.html` is opened from that listing, which on a merge request pipeline is the changes page (UI-BRD-95). Which view the instance gives an HTML artifact is the instance's own, and is not checked here.

### UI-BRD-18 — The CI job `ui-react-native-board` installs the consumer's dependencies, builds its Storybook with the generated stories and then the board
- **kind:** req
- **depends:** UI-BRD-12, UI-BRD-15, UI-BRD-17, UI-BRD-21, UI-BRD-70, UI-BRD-71, UI-BRD-74, TOOL-IMG-4

`.claude/stack/ui-react-native/ci/ui-rn-board.yml` defines `ui-react-native-board` with the artifact and `expose_as` of UI-BRD-17, the merge request rule of UI-BRD-70, the default-branch rule of UI-BRD-71 and the input list of UI-BRD-21, on the image of the layer. It runs `ui-rn-samples.cjs`, `ui-board.cjs stories`, the Storybook build of the layer's other jobs, and `ui-board.cjs build --storybook <build dir>` with the `--build-time` of UI-BRD-74.
The dependencies are installed as the screenshot job installs them, and Storybook and react-native-web are the consumer's own, as for that job.

### UI-BRD-20 — On a merge request pipeline `ui-web-board` is offered only when a path it reads changes, and on a default-branch push it is in the pipeline always
- **kind:** req
- **depends:** UI-BRD-17, UI-BRD-31, UI-BRD-33, UI-BRD-70, CI-FP-1, CI-FP-2, CI-FP-3, CI-FP-4

The merge-request-event rule of `ui-web-board` matches only when the merge request changes a path of its input list, compared with the default branch (CI-FP-1); the push rule carries no filter (CI-FP-3).
The machinery part, not overridable (CI-FP-2): `.claude/stack/ui-web/ci/ui-web-board.yml`, `.claude/stack/ui/**/*`, `.gitlab-ci.yml`, `.claude/ui-web.json`, `.claude/ui-react-native.json` (UI-BRD-33) and `**/tsconfig*.json`, since the composition parser resolves the imports of a template through the project's TypeScript configuration and its `extends` chain. The paths that the install and the Storybook build read are UI-BRD-31's.
The layout-dependent part is variables with defaults, set by a consumer in the hook `.ui-web-board-project` (CI-FP-4): `UI_WEB_BOARD_DESIGN_INPUT` `src/**/design/**/*`, `UI_WEB_BOARD_GLOBAL_INPUT` `design/**/*`, `UI_WEB_BOARD_SOURCE_INPUT` `src/**/*`, the code the templates are read from, and those of UI-BRD-31. A path the job might read is in the list.

### UI-BRD-30 — On a merge request pipeline `ui-web-board` and on a release pipeline `ui-web-board-release` install the consumer's dependencies and build its Storybook themselves, and take no artifact of the screenshot job
- **kind:** req
- **depends:** UI-BRD-17, UI-BRD-18, UI-BRD-50, UI-BRD-72, UI-WEB-33, UI-WEB-42, UI-WEB-44, UI-WEB-124

Before the board the job runs the Playwright version preflight (UI-WEB-124), installs the consumer's dependencies as UI-WEB-42 says and builds Storybook with the command the job script resolves (UI-WEB-33), into `storybook-static`, as `ui-react-native-board` does for its own (UI-BRD-18). A tree with no `storybook` package stops the job before the build, as UI-WEB-44 says.
On these pipelines the job has no `needs` on `ui-web-screenshots` and reads none of its artifacts, so a merge request that starts the board but not the screenshot job still builds a Storybook. On a push to the default branch `ui-web-board` takes the build of the screenshot job instead (UI-BRD-50).

### UI-BRD-31 — The input list of `ui-web-board` also names the paths the Storybook build reads
- **kind:** req
- **depends:** UI-BRD-20, UI-BRD-30, UI-WEB-118, UI-WEB-120, CI-FP-2, CI-FP-4

The list adds, not overridable (CI-FP-2), every machinery path of `ui-web-screenshots` (UI-WEB-120): the layer under `.claude/stack/ui-web/`, every package manifest, the lock files, the files that steer the install and the Storybook build, and every `.storybook/` directory.
It adds the variables `UI_WEB_STYLE_INPUT`, `UI_WEB_TOKENS_INPUT` and `UI_WEB_SOURCE_INPUT` with the defaults of UI-WEB-118, set in the hook `.ui-web-board-project` (CI-FP-4). A change to any of them starts the job, since the Storybook it builds changes with them, and the list errs wide.

### UI-BRD-21 — On a merge request pipeline `ui-react-native-board` is offered only when a path of the screenshot job's list or of its own fragment changes
- **kind:** req
- **depends:** UI-BRD-18, UI-BRD-20, UI-BRD-33, UI-BRD-70, UI-BRD-71, UI-RN-25, UI-RN-65, CI-FP-1, CI-FP-2, CI-FP-3

The filter and the push rule, which carries no filter, are those of UI-BRD-20, with the way the job is in the pipeline of UI-BRD-70 and UI-BRD-71 and with the input list of `ui-react-native-screenshots` (UI-RN-25, UI-RN-65): its machinery paths, the layer's own, the package manifests, the lock files and the Storybook and build configuration files, and its variables `UI_RN_STYLE_INPUT`, `UI_RN_TOKENS_INPUT`, `UI_RN_DESIGN_INPUT` and `UI_RN_SOURCE_INPUT` with their defaults, overridden in the hook `.ui-react-native-board-project`.
The list also names `.claude/stack/ui-react-native/ci/ui-rn-board.yml`, `.claude/ui-web.json` and `.claude/ui-react-native.json` (UI-BRD-33), and the CI-FP-2 rule that it errs wide holds.

### UI-BRD-19 — Publishing the board of the default branch is the consumer's own, and the layer ships no job for it
- **kind:** info
- **depends:** UI-BRD-17, UI-BRD-18, UI-BRD-71

The default-branch pipeline holds the board job (UI-BRD-17, UI-BRD-18), so a consumer's own job can take its artifact with `needs: [<job>]` and put it where the consumer serves its reports. The layer ships no job, no variable and no setting for that step, and names no static server.
Where the board job is manual on the default branch (the React Native board, UI-BRD-71), a consumer job with such a `needs` waits until the board job is played, and takes no artifact if it never is; the layer sets nothing for that case either.

### UI-BRD-32 — The tree keeps its scroll offset when an entry is opened, and the page script holds all client-side state
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-6, UI-BRD-7, UI-BRD-16, UI-BRD-33, UI-BRD-81

Opening an entry of the tree leaves the tree at the scroll offset it had, so entries opened one after another need no scrolling of the tree. The offset is kept in the browser between pages; a page opened with no kept offset starts the tree at the top.
The scroll offset, the selected state (UI-BRD-7) and the selected width (UI-BRD-33) are state of the scripts of the page: the page script, which is the same on every page, holds the scroll offset and the selected state, and the selected width where the platform has no `boardWidths`; the width script of a page of a platform with it holds the selected width (UI-BRD-81). None of them is written into the generated HTML (UI-BRD-16).

### UI-BRD-33 — A screen or a layout opens at the viewport width of its platform, with a switch to the width of the other platform
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-7, UI-BRD-9, UI-BRD-13, UI-BRD-32, UI-BRD-77, UI-BRD-78, UI-WEB-3, UI-RN-3

The page of a screen or of a layout has, next to the state switcher, a width switch with two choices: the width of the `viewport` key of `.claude/ui-web.json` (UI-WEB-3) and that of `.claude/ui-react-native.json` (UI-RN-3), each read with the default of its layer when the file or the key is absent; the board has no setting of its own for either.
A page opens at the width of its own platform (UI-BRD-9): a web state at the web one, a React Native state at the React Native one; the switch offers the other. The frame of the selected state, a screen composed in its layout (UI-BRD-13) included, has the chosen width and is not scaled; the switch changes that width in place and keeps the selected state. The frames of base elements and blocks are not affected.
This is the page as built without the key `boardWidths`; with it for a platform, the pages of that platform take their widths and their switch from the list (UI-BRD-77, UI-BRD-78).

### UI-BRD-35 — A web state page reports its content height to the board page, which sizes the frame from it
- **kind:** req
- **depends:** UI-BRD-14, UI-BRD-37

The board adds one script element, the reporter, at the end of every web sample it copies for a state and of every composed page (UI-BRD-14); the other bytes of the page stay as they are, and the reporter is the same bytes in every page. It posts the content height of its page in whole pixels to its parent window at load and whenever the height changes, which works across the opaque origin a browser gives a frame opened from `file://`.
The board page sizes a state frame from the report of the window inside that frame and ignores a message from any other window. Before the first report a frame has a fixed default height. In a composed page the same script sizes the screen frame from its report and then reports the height of the composed page.
A page whose layout is pinned to the viewport height (`height:100%`, `100vh`) has no content height of its own: its frame keeps the height it has, with no scrollbar. A story page is a page the board does not write: UI-BRD-37 says how it reports.

### UI-BRD-37 — The shipped Storybook preview templates import the reporter, so a story frame is sized like a sample frame
- **kind:** req
- **depends:** UI-BRD-12, UI-BRD-35, UI-WEB-16, UI-RN-17, UI-ANG-39

`stack/ui-web/templates/storybook-preview.ts`, `stack/angular/templates/storybook-preview.ts` and `stack/ui-react-native/templates/storybook-preview.ts` import the reporter of UI-BRD-35, which styles nothing and posts nothing in a page that is not framed. A story page of the consumer's built Storybook (UI-BRD-12), which the board copies as it is, therefore reports, and the board sizes its frame as it sizes a sample frame.
Only a story built without the shipped preview, because the consumer replaced it, cannot report: its frame keeps the default height and its own scrollbar.

### UI-BRD-36 — A `.claude/ui-web.json` or `.claude/ui-react-native.json` that cannot be read as a config is exit 2 naming the file
- **kind:** req
- **depends:** UI-BRD-3, UI-BRD-33, UI-BRD-77

When the file exists and is unreadable, is not a JSON object or has a `viewport` that is not `<width>x<height>` in whole pixels (UI-BRD-33), `build` exits 2 with one message on standard error that names the file, and writes nothing. An absent file or an absent `viewport` key is no error: the default of the layer holds. A `boardWidths` of the wrong shape is the same error, naming the key too (UI-BRD-77).

### UI-BRD-38 — The previous release tag is the highest `vX.Y.Z` tag that is an ancestor of the built commit and does not point at it
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-41, UI-BRD-43

The built commit is `HEAD` of the git work tree that holds `--root` (UI-BRD-43); uncommitted changes of the work tree are no part of the comparison.
A release tag is a tag named `v` and three decimal numbers separated by dots, nothing before or after it; any other tag, such as one with a prerelease suffix, is ignored. An annotated tag counts by the commit it points at.
Of the release tags whose commit is an ancestor of the built commit, the build drops every one that points at the built commit itself, so the pipeline of a tag compares with the release before it. The previous release tag is the highest of the rest, comparing the three numbers as numbers, in order. No tag left: UI-BRD-41.

### UI-BRD-39 — The files of an entity are everything in its `design/` subfolder and its story files, on both platforms
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-40, UI-ENT-3, UI-STP-10, UI-STP-11, UI-STR-8, UI-STR-9, UI-WEB-15, UI-RN-15

A path belongs to the entity whose folder (the `path` of UI-ENT-3) holds it, and counts for its mark (UI-BRD-40) only when it is one of:
1. a file at any depth of the `design/` subfolder (UI-STR-8): the passport, the stylesheet, the samples and the baselines (UI-STP-10, UI-STP-11), whichever the platform (a web entity's `.html` samples and `<name>.css`, a React Native entity's `*.sample.tsx` samples and `<name>.styles.ts`), and any other file there;
2. a `*.stories.*` file at any depth of the entity folder outside `design/`, the story files that lie beside the component (UI-WEB-15, UI-RN-15).
The code and the tests of the folder, a story file outside the entity folder and the global design files (UI-STR-9) count for no entity. The generated `.ui-board-samples` is never committed and counts for none.

### UI-BRD-40 — An entity is `new`, `changed` or unmarked by comparing the previous release tag with the built commit, and one that was there and is gone is `removed`
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-38, UI-BRD-39, UI-BRD-42, UI-ENT-1, UI-ENT-4, UI-STP-1

Marks come from git alone: the tree of the previous release tag (UI-BRD-38) against the tree of the built commit, with paths relative to `--root`, rename detection off, so a moved entity is `removed` at the old path and `new` at the new one. An entity with a problem (UI-ENT-4) is marked like any other.
`new`: the tag's tree holds no passport `<path>/design/<name>.json` (UI-STP-1) at the entity's folder. `changed`: it holds one, and a file of UI-BRD-39 of the entity differs between the two trees: added, deleted, changed in content or in file mode. Neither: unmarked.
`removed`: the tag's tree holds an entity, found by the rule of UI-ENT-1 on that tree, whose path is no entity of the build. It gets no page and no tree line, and is listed only by the delta page (UI-BRD-42).
An entity that exists only as an uncommitted file is `new`; an uncommitted edit makes no `changed`.

### UI-BRD-41 — With no previous release tag every entity is `new`, and the board says that no tag was found
- **kind:** req
- **depends:** UI-BRD-38, UI-BRD-40, UI-BRD-42

When UI-BRD-38 finds no tag, including when the only release tag points at the built commit, every entity is `new` and none is `removed`. The build exits 0.
The first line of the delta page (UI-BRD-42) is `No previous release tag was found: every entity is new.`, and the link to the delta page on `index.html` has the text `Changes (no previous release tag: every entity is new)`, a text of its own and not the tag's place of `Changes since <tag>` filled with that line.

### UI-BRD-42 — `delta.html` lists the new, changed and removed entities and names the tag, and `index.html` links to it first
- **kind:** req
- **depends:** UI-BRD-5, UI-BRD-6, UI-BRD-7, UI-BRD-38, UI-BRD-40, UI-BRD-41, UI-BRD-43, UI-BRD-90

Every build that has marks (UI-BRD-43) writes `delta.html` in the output root, made by the page shell of UI-BRD-5, and the first link in the content of `index.html` is the link to it (in a build with `--changes`, whose `index.html` is the changes page, the link follows the cause line, UI-BRD-90), with the text `Changes since <tag>`, or, when there is no previous release tag, the text of UI-BRD-41.
The page's first line is `Compared with <tag>` or, with no tag, the line of UI-BRD-41. Then come the lists `new`, `changed` and `removed`, in this order, each with its count and its entities in byte order of path; a `new` or `changed` entry links to the entity page, a `removed` one is its path alone. A list with no entity is not shown, and no entity at all gives the line `No changes since <tag>`, or `No entities.` when there is no tag.
The tree line of UI-BRD-6 and the top of the entity page of UI-BRD-7 carry the mark text `new` or `changed` of a marked entity.

### UI-BRD-43 — A build outside a git work tree is a build with no marks, not a usage error
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-5, UI-BRD-42, UI-BRD-44

The script looks for a `.git` entry, folder or file, in `--root` and in each parent directory, without running git. When there is none, `--root` is outside a git work tree: the build writes no mark, no `delta.html` and no link to it, `index.html` carries the line `No change marks: --root is not in a git work tree.`, and the exit is 0. A source tree unpacked from an archive builds as before.
When there is a `.git` entry, the build has marks, and every failure of git is UI-BRD-44, never this case.

### UI-BRD-44 — A git failure is exit 2 naming the cause, and a shallow clone is deepened first so that the tag exists
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-3, UI-BRD-38, UI-BRD-41, UI-BRD-43

In a git work tree (UI-BRD-43), a `git` that cannot run, a git command that fails, a repository with no commit or a failed fetch is exit 2 with one message on standard error naming the git command and git's own error text, and nothing written; the build never turns it into all `new` (UI-BRD-41) or into no marks.
When `git rev-parse --is-shallow-repository` prints `true`, the build first runs `git fetch --tags --unshallow origin`, so the tags and the history UI-BRD-38 reads exist; a missing remote `origin` or a fetch that fails is the exit 2 above. A repository that is not shallow is not fetched, and a tag it lacks is UI-BRD-41.
This fetch is the build's only network use and writes only into the `.git` folder.

### UI-BRD-45 — Every board page shows the build time, which is the value of `--build-time` or else the clock
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-3, UI-BRD-5, UI-BRD-14, UI-BRD-47, UI-BRD-74

`--build-time <time>` takes UTC in the form `YYYY-MM-DDTHH:MM:SSZ`. Without the option the build reads the clock once, at its start, and uses the same form in whole seconds. A value of another form is exit 2 (UI-BRD-3). Every board job passes the creation time of its pipeline (UI-BRD-74).
Each page the page shell makes (UI-BRD-5): `index.html`, `delta.html` and every entity page, shows the line `Built <time>` with that text unchanged, so all pages of one build show one time. A composed page (UI-BRD-14) is frame content and shows none.
The time is an input of the build (UI-BRD-47).

### UI-BRD-46 — The script has no exit 1, and a git failure or a refused build time is exit 2
- **kind:** req
- **depends:** UI-BRD-3, UI-BRD-23, UI-BRD-44, UI-BRD-45

The script has no exit 1, and the lines of UI-BRD-23 follow the problem lines of UI-BRD-3.
Exit 2 also, with one message on standard error and nothing written, in two more cases: a git failure (UI-BRD-44) and a `--build-time` of another form than UI-BRD-45 gives.

### UI-BRD-47 — The input of a build is its tree, its build time and the git history its marks read
- **kind:** req
- **depends:** UI-BRD-16, UI-BRD-40, UI-BRD-45, UI-BRD-60, UI-LAY-8

Two builds with the same input tree, the same `--build-time` value and the same git history give byte-identical output (UI-BRD-16). The history that counts is what UI-BRD-40 reads: the previous release tag, its tree and the built commit.
A build with no `--build-time` takes the clock (UI-BRD-45) and is not claimed identical to another.
The worker count of UI-LAY-8 is no input of a build: the output is the same for every legal value of it (UI-BRD-60).
