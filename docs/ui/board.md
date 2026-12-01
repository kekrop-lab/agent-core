### UI-BRD-1 — `ui-board.cjs build` builds one static board of the UI entities into a directory
- **kind:** req
- **depends:** UI-LAY-3, UI-ENT-1, UI-SCK-1, UI-BRD-12, UI-BRD-32, UI-BRD-33, UI-BRD-34, UI-BRD-35

The layer ships `.claude/stack/ui/tooling/ui-board.cjs`, a Node-core-only script with the command `build` and the options `--root <dir>` (default: the current directory), `--out <dir>` (default `ui-board`, relative to the root) and `--storybook <dir>` (UI-BRD-12).
It reads the entities and what each is built from through `ui-composition.cjs` (UI-SCK-1), reads no config file except the `viewport` keys of UI-BRD-33, and writes only below the output directory. It needs no network and no dependency to install, and no browser or Playwright except to find the stories of web states, which the image of UI-BRD-34 carries.
The board is one tree of static files that opens from `file://`: every page carries the one page script of the board (UI-BRD-32), a web state page carries the reporter of UI-BRD-35, and no page loads a resource over the network.

### UI-BRD-2 — The output directory is emptied and rewritten only when the script made it, and `--out` never lies inside an entity folder
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-3, UI-ENT-1, UI-SCB-2

A build writes the marker file `.ui-board` in the output directory. When the directory exists, is not empty and holds no marker, the run refuses it with exit 2 and writes nothing; when it holds the marker, the build removes the directory's content and writes the board afresh, so a removed entity leaves no page behind. The discovery skips every directory that holds the marker, so an earlier board inside the root is never read as entities.
`--out` inside the folder of an entity, that is a path that is or lies below a folder holding a passport (UI-ENT-1), is exit 2 too: the board is never written into the sources, and so never into a `design/baselines` folder (UI-SCB-2).

### UI-BRD-3 — `build` exits 0 with one last line, and exits 2 on a usage error
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-2, UI-BRD-5, UI-BRD-11, UI-BRD-12, UI-BRD-22, UI-BRD-23, UI-BRD-27, UI-BRD-34, UI-BRD-36, UI-ENT-4, UI-ENT-6

Exit 0: the board is written. The last line on standard output is `ui-board: wrote <n> entities`, with `<n>` the number of entity pages (UI-BRD-5). A problem of the discovery (UI-ENT-4) does not stop the build: its entity gets a page that names the problem (UI-BRD-11), and one line `ui-board: <passport path>: [<code>] <reason>` per problem comes before the last line, in the order of UI-ENT-4.
Exit 2, with one message on standard error and nothing written: an unknown command or option, a `--root` that is not a directory, an `--out` that UI-BRD-2 refuses, a React Native state with no `--storybook` or with no story in it (UI-BRD-12), a composed story missing from it (one message naming the story and the `.ui-board-samples` entry, UI-BRD-22), a config file that UI-BRD-36 refuses, a `--storybook` UI-BRD-27 refuses, a browser or story failure of UI-BRD-34, or a directory of the old layout under the root (UI-ENT-6).
The script has no exit 1 and the lines of UI-BRD-23 follow the problem lines.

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
- **depends:** UI-BRD-1, UI-BRD-6, UI-BRD-7, UI-BRD-35, UI-ENT-3, UI-STR-9

`index.html` is the board's first page: the tree of UI-BRD-6 and the count of entities of each level. The page of an entity is `entities/<entity path>.html`, with the `path` of the discovery entry (UI-ENT-3). Every page, of a web entity and of a React Native one alike, is made by one page shell: the whole tree on its left and the entity on its right (UI-BRD-7).
The files a sample reads are copied byte for byte, except that a web sample gets the reporter of UI-BRD-35, at their repository paths, below `files/`: the `design/` subfolder of every entity and the `design` folder directly under the root (UI-STR-9), without any `baselines` folder. A sample link to a file outside these is not followed by the board.

### UI-BRD-6 — The tree groups base elements by group, blocks by domain and screens by layout
- **kind:** req
- **depends:** UI-BRD-5, UI-BRD-32, UI-ENT-2, UI-ENT-4, UI-STR-10, UI-STP-6

The tree is a column of its own on the left of every page: it stays in view while the entity on the right scrolls, and it scrolls by itself when it is longer than the window (UI-BRD-32).
The tree has three branches in this order: base elements, blocks and screens. Under `base` and `blocks` an entity stands under the `group` of the discovery entry (UI-ENT-2, UI-STR-10); a block with no group stands under the name of its feature, which the path gives.
Under `screens` a screen stands under the layout its passport names in `layout` (UI-STP-6), and the layout itself is the first line of its branch. A screen whose `layout` names no layout entity stands under that name with the mark `missing layout`.
An entry with no level of the four, which only an entry with a problem can be (UI-ENT-4), stands in a fourth branch `unplaced`.
Names are sorted in byte order at every depth, and each leaf is a link to the page of the entity.

### UI-BRD-7 — An entity page shows one entity, its states as a switcher at the top and the selected state in place
- **kind:** req
- **depends:** UI-BRD-5, UI-BRD-10, UI-BRD-35, UI-ENT-3, UI-STP-11

The page shows one entity. At its top is a switcher with one button per state of the resolved `states` of the entry (UI-ENT-3), in the passport order, each named by its state; the first state is selected when the page opens. The page also states the level, the group, the route of a screen and the `id` of a base element or a block.
Only the selected state is shown, in place below the switcher, as the state's preview (UI-BRD-10), so a state inherited through `extends` shows the preview of the entity it comes from. Choosing another state replaces the shown one and does not scroll the page.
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
- **depends:** UI-BRD-5, UI-BRD-9, UI-BRD-24, UI-BRD-25, UI-BRD-26, UI-BRD-27, UI-BRD-35, UI-BRD-37, UI-STP-11, UI-WEB-18

The preview of a web state that has a story (UI-BRD-24) is a frame onto the story page of the copied Storybook (UI-BRD-27), the page that `ui-web-renderer.cjs` opens for the screenshot comparison, so the board shows the render of the component and not a hand-written sample. The board never draws a story into an image and never rewrites the story's markup.
The frame takes the height of its content by the report of its page (UI-BRD-35): a story page reports through the shipped preview template (UI-BRD-37), a sample page through the reporter the board adds.
A web state with no story shows its sample with a marker (UI-BRD-25), and the sample stays reachable as a second view of every web state (UI-BRD-26).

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

### UI-BRD-24 — The story of a web state is found as the screenshot job finds it: the board opens every story of the built Storybook in the headless browser and reads its `ds` and `state`
- **kind:** req
- **depends:** UI-BRD-7, UI-BRD-10, UI-BRD-16, UI-BRD-25, UI-BRD-27, UI-BRD-29, UI-BRD-34, UI-ENT-3, UI-WEB-18, UI-WEB-123

Given `--storybook` and at least one web state, the board opens each story entry of the build's `index.json` through `ui-web-renderer.cjs`, in byte order of the story id, and reads `data-ui-web-ds`, `data-ui-web-screen` and `data-ui-web-state` of its body (UI-WEB-123). A story with none of the first two is no state story.
The story of a base element's or a block's state has `ds` equal to its `id` and `state` equal to the state name (UI-WEB-18); that of a screen's or a layout's has `screen` equal to its `path` (UI-ENT-3) and the `state` (UI-BRD-29). Both are taken from the entity the sample comes from (UI-BRD-7). Of several stories the first by story id in byte order wins. A story with both `ds` and `screen` is an element story, as the screenshot job reads it; its `screen` is ignored. No story, or no `--storybook`: UI-BRD-25.
The board takes only these values from the browser, no pixel, size or time, so the same tree and Storybook give the same pages (UI-BRD-16). Failures: UI-BRD-34.

### UI-BRD-29 — A screen or a layout gets a story of its own by naming its entity `path` as the `screen` parameter of the story
- **kind:** info
- **depends:** UI-BRD-24, UI-BRD-25, UI-WEB-18, UI-WEB-123, UI-WEB-125

For a base element or a block the story parameters of UI-WEB-18 are all the board needs, so a consumer does nothing for them. A screen or a layout has no element ID: a consumer that wants one of its states rendered from a story sets in that story's parameters `screen` to the entity's `path` and `state` to the state name, which the preview template copies to the body (UI-WEB-123). `ds` is not used for it.
A story with `screen` and no `ds` is no element story, so the accessibility jobs never see it and no job compares it with a baseline; the screenshot job reads it only for the check of UI-WEB-125. Without it the state shows its sample with the line of UI-BRD-25.

### UI-BRD-34 — Finding stories needs the browser of `UI_WEB_IMAGE`; a browser that cannot start and a story that does not render are exit 2
- **kind:** req
- **depends:** UI-BRD-3, UI-BRD-24, UI-WEB-35, UI-WEB-65

The browser starts only when `--storybook` is given and the root has a web state; a board with no web state, or with no `--storybook`, stays browserless. The image `UI_WEB_IMAGE` carries it.
A browser that cannot start, or a story that Storybook reports as failed to render or that shows neither its content nor an error within the renderer's own bound, is exit 2 with one message on standard error naming the story id, and nothing is written. The screenshot job fails its run in these cases as well, with exit 1, which the board does not have (UI-BRD-3).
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
- **depends:** UI-BRD-10, UI-BRD-11, UI-BRD-14, UI-BRD-24

The preview of a web state with no story (UI-BRD-24), for a design-first entity whose component is not written yet, is its sample in a frame, as the sample of a screen is composed in its layout (UI-BRD-14), with the line `mockup, no component yet` above the frame. The line is on the page's own markup and not in the sample, which the board never rewrites.
A state with a story has no such line. A state whose sample is not copied shows `sample missing` (UI-BRD-11) and no frame.

### UI-BRD-26 — The sample of a web state stays a second view beside its rendered state, and nothing compares the two
- **kind:** req
- **depends:** UI-BRD-7, UI-BRD-10, UI-BRD-11, UI-BRD-14, UI-BRD-24, UI-BRD-25, UI-BRD-35

Every web state with a story has two views, the rendered story (UI-BRD-10) first and the sample view second, both in the place of the selected state of UI-BRD-7: a frame onto the copied HTML sample, and for a screen the sample composed in its layout (UI-BRD-14). A state with no story has only the sample view, which is its preview (UI-BRD-25).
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

### UI-BRD-16 — Two builds of the same input tree give byte-identical HTML
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-5, UI-BRD-7, UI-BRD-14, UI-BRD-32, UI-BRD-33, UI-BRD-35

Every page and every composed page carries no time, no host or absolute path, no random value and no build number, and uses LF line ends; every list is sorted in byte order, as the other scripts of the layer sort theirs, and a sibling follows the order of the passport only where UI-BRD-7 says so.
The client-side state of UI-BRD-32 and UI-BRD-33 (tree scroll offset, selected state, selected width) lives in the page script and is never written into the HTML, which holds only the initial selection.
The copied files are byte copies, a web sample with the same reporter bytes of UI-BRD-35 added, so the whole output tree, the marker file included, is identical for the same input tree; a copied Storybook build is the consumer's own and is not claimed identical.

### UI-BRD-17 — The CI job `ui-web-board` builds the board from the consumer's Storybook on merge request and default-branch pipelines and exposes it on the merge request
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-2, UI-BRD-18, UI-BRD-20, UI-BRD-27, UI-BRD-30, UI-LAY-3, UI-WEB-35

`.claude/stack/ui-web/ci/ui-web-board.yml` defines `ui-web-board` in the `verify` stage on the image of the screenshot jobs, `UI_WEB_IMAGE` (UI-WEB-35), blocking and interruptible. After the steps of UI-BRD-30 it runs `node .claude/stack/ui/tooling/ui-board.cjs build --storybook storybook-static` from the repository root. The job belongs to the web layer, so a project that selects the React Native layer and not the web layer never receives it; no rule of the job looks at the files of the tree to tell the platforms apart.
Its `rules:` are a merge request pipeline, filtered as UI-BRD-20 says, and a push to the default branch with no filter. It publishes the output directory as a job artifact with `expose_as`, so GitLab lists the board among the merge request's job artifacts; the board's `index.html` is opened from that listing. Which view the instance gives an HTML artifact is the instance's own, and is not checked here.

### UI-BRD-18 — The CI job `ui-react-native-board` installs the consumer's dependencies, builds its Storybook with the generated stories and then the board
- **kind:** req
- **depends:** UI-BRD-12, UI-BRD-15, UI-BRD-17, UI-BRD-21, TOOL-IMG-4

`.claude/stack/ui-react-native/ci/ui-rn-board.yml` defines `ui-react-native-board` with the rules, the artifact and `expose_as` of UI-BRD-17 and the input list of UI-BRD-21, on the image of the layer. It runs `ui-rn-samples.cjs`, `ui-board.cjs stories`, the Storybook build of the layer's other jobs, and `ui-board.cjs build --storybook <build dir>`.
The dependencies are installed as the screenshot job installs them, and Storybook and react-native-web are the consumer's own, as for that job.

### UI-BRD-20 — On a merge request pipeline `ui-web-board` runs only when a path it reads changes, and on a default-branch push it runs always
- **kind:** req
- **depends:** UI-BRD-17, UI-BRD-31, UI-BRD-33, CI-FP-1, CI-FP-2, CI-FP-3, CI-FP-4

The merge-request-event rule of `ui-web-board` matches only when the merge request changes a path of its input list, compared with the default branch (CI-FP-1); the push rule carries no filter (CI-FP-3).
The machinery part, not overridable (CI-FP-2): `.claude/stack/ui-web/ci/ui-web-board.yml`, `.claude/stack/ui/**/*`, `.gitlab-ci.yml`, `.claude/ui-web.json`, `.claude/ui-react-native.json` (UI-BRD-33) and `**/tsconfig*.json`, since the composition parser resolves the imports of a template through the project's TypeScript configuration and its `extends` chain. The paths that the install and the Storybook build read are UI-BRD-31's.
The layout-dependent part is variables with defaults, set by a consumer in the hook `.ui-web-board-project` (CI-FP-4): `UI_WEB_BOARD_DESIGN_INPUT` `src/**/design/**/*`, `UI_WEB_BOARD_GLOBAL_INPUT` `design/**/*`, `UI_WEB_BOARD_SOURCE_INPUT` `src/**/*`, the code the templates are read from, and those of UI-BRD-31. A path the job might read is in the list.

### UI-BRD-30 — `ui-web-board` installs the consumer's dependencies and builds its Storybook itself, and takes no artifact of the screenshot job
- **kind:** req
- **depends:** UI-BRD-17, UI-BRD-18, UI-WEB-33, UI-WEB-42, UI-WEB-44, UI-WEB-124

Before the board the job runs the Playwright version preflight (UI-WEB-124), installs the consumer's dependencies as UI-WEB-42 says and builds Storybook with the command the job script resolves (UI-WEB-33), into `storybook-static`, as `ui-react-native-board` does for its own (UI-BRD-18). A tree with no `storybook` package stops the job before the build, as UI-WEB-44 says.
The job has no `needs` on `ui-web-screenshots` and reads none of its artifacts, so a merge request that starts the board but not the screenshot job still builds a Storybook.

### UI-BRD-31 — The input list of `ui-web-board` also names the paths the Storybook build reads
- **kind:** req
- **depends:** UI-BRD-20, UI-BRD-30, UI-WEB-118, UI-WEB-120, CI-FP-2, CI-FP-4

The list adds, not overridable (CI-FP-2), every machinery path of `ui-web-screenshots` (UI-WEB-120): the layer under `.claude/stack/ui-web/`, every package manifest, the lock files, the files that steer the install and the Storybook build, and every `.storybook/` directory.
It adds the variables `UI_WEB_STYLE_INPUT`, `UI_WEB_TOKENS_INPUT` and `UI_WEB_SOURCE_INPUT` with the defaults of UI-WEB-118, set in the hook `.ui-web-board-project` (CI-FP-4). A change to any of them starts the job, since the Storybook it builds changes with them, and the list errs wide.

### UI-BRD-21 — On a merge request pipeline `ui-react-native-board` runs only when a path of the screenshot job's list or of its own fragment changes
- **kind:** req
- **depends:** UI-BRD-18, UI-BRD-20, UI-BRD-33, UI-RN-25, UI-RN-65, CI-FP-1, CI-FP-2, CI-FP-3

The filter and the push rule are those of UI-BRD-20, with the input list of `ui-react-native-screenshots` (UI-RN-25, UI-RN-65): its machinery paths, the layer's own, the package manifests, the lock files and the Storybook and build configuration files, and its variables `UI_RN_STYLE_INPUT`, `UI_RN_TOKENS_INPUT`, `UI_RN_DESIGN_INPUT` and `UI_RN_SOURCE_INPUT` with their defaults, overridden in the hook `.ui-react-native-board-project`.
The list also names `.claude/stack/ui-react-native/ci/ui-rn-board.yml`, `.claude/ui-web.json` and `.claude/ui-react-native.json` (UI-BRD-33), and the CI-FP-2 rule that it errs wide holds.

### UI-BRD-19 — Publishing the board of the default branch is the consumer's own, and the layer ships no job for it
- **kind:** info
- **depends:** UI-BRD-17, UI-BRD-18

The default-branch pipeline runs the board job (UI-BRD-17, UI-BRD-18), so a consumer's own job can take its artifact with `needs: [<job>]` and put it where the consumer serves its reports. The layer ships no job, no variable and no setting for that step, and names no static server.

### UI-BRD-32 — The tree keeps its scroll offset when an entry is opened, and the page script holds all client-side state
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-6, UI-BRD-7, UI-BRD-16, UI-BRD-33

Opening an entry of the tree leaves the tree at the scroll offset it had, so entries opened one after another need no scrolling of the tree. The offset is kept in the browser between pages; a page opened with no kept offset starts the tree at the top.
The scroll offset, the selected state (UI-BRD-7) and the selected width (UI-BRD-33) are state of the page script, which is the same on every page: none of them is written into the generated HTML (UI-BRD-16).

### UI-BRD-33 — A screen or a layout opens at the viewport width of its platform, with a switch to the width of the other platform
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-7, UI-BRD-9, UI-BRD-13, UI-BRD-32, UI-WEB-3, UI-RN-3

The page of a screen or of a layout has, next to the state switcher, a width switch with two choices: the width of the `viewport` key of `.claude/ui-web.json` (UI-WEB-3) and that of `.claude/ui-react-native.json` (UI-RN-3), each read with the default of its layer when the file or the key is absent; the board has no setting of its own for either.
A page opens at the width of its own platform (UI-BRD-9): a web state at the web one, a React Native state at the React Native one; the switch offers the other. The frame of the selected state, a screen composed in its layout (UI-BRD-13) included, has the chosen width and is not scaled; the switch changes that width in place and keeps the selected state. The frames of base elements and blocks are not affected.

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
- **depends:** UI-BRD-3, UI-BRD-33

When the file exists and is unreadable, is not a JSON object or has a `viewport` that is not `<width>x<height>` in whole pixels (UI-BRD-33), `build` exits 2 with one message on standard error that names the file, and writes nothing. An absent file or an absent `viewport` key is no error: the default of the layer holds.
