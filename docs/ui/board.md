### UI-BRD-1 — `ui-board.cjs build` builds one static board of the UI entities into a directory
- **kind:** req
- **depends:** UI-LAY-3, UI-ENT-1, UI-SCK-1, UI-BRD-12

The layer ships `.claude/stack/ui/tooling/ui-board.cjs`, a Node-core-only script with the command `build` and the options `--root <dir>` (default: the current directory), `--out <dir>` (default `ui-board`, relative to the root) and `--storybook <dir>` (UI-BRD-12).
It reads the entities and what each is built from through `ui-composition.cjs` (UI-SCK-1), reads no config file, and writes only below the output directory. It needs no network, no browser and no dependency to install.
The board is one tree of static files that opens from `file://`: the pages carry no script and load no resource over the network.

### UI-BRD-2 — The output directory is emptied and rewritten only when the script made it, and `--out` never lies inside an entity folder
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-3, UI-ENT-1, UI-SCB-2

A build writes the marker file `.ui-board` in the output directory. When the directory exists, is not empty and holds no marker, the run refuses it with exit 2 and writes nothing; when it holds the marker, the build removes the directory's content and writes the board afresh, so a removed entity leaves no page behind. The discovery skips every directory that holds the marker, so an earlier board inside the root is never read as entities.
`--out` inside the folder of an entity, that is a path that is or lies below a folder holding a passport (UI-ENT-1), is exit 2 too: the board is never written into the sources, and so never into a `design/baselines` folder (UI-SCB-2).

### UI-BRD-3 — `build` exits 0 with one last line, and exits 2 on a usage error
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-2, UI-BRD-5, UI-BRD-11, UI-BRD-12, UI-BRD-22, UI-BRD-23, UI-ENT-4, UI-ENT-6

Exit 0: the board is written. The last line on standard output is `ui-board: wrote <n> entities`, with `<n>` the number of entity pages (UI-BRD-5). A problem of the discovery (UI-ENT-4) does not stop the build: its entity gets a page that names the problem (UI-BRD-11), and one line `ui-board: <passport path>: [<code>] <reason>` per problem comes before the last line, in the order of UI-ENT-4.
Exit 2, with one message on standard error and nothing written: an unknown command or option, a `--root` that is not a directory, an `--out` that UI-BRD-2 refuses, a React Native state with no `--storybook` or with no story in it (UI-BRD-12), a composed story missing from it (one message naming the story and the `.ui-board-samples` entry, UI-BRD-22), or a directory of the old layout under the root (UI-ENT-6).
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
- **depends:** UI-BRD-1, UI-BRD-6, UI-ENT-3, UI-STR-9

`index.html` is the board's first page: the tree of UI-BRD-6 and the count of entities of each level. The page of an entity is `entities/<entity path>.html`, with the `path` of the discovery entry (UI-ENT-3). Every page holds the whole tree on its left and the entity on its right, so a page works with no script.
The files a sample reads are copied byte for byte, at their repository paths, below `files/`: the `design/` subfolder of every entity and the `design` folder directly under the root (UI-STR-9), without any `baselines` folder. A sample link to a file outside these is not followed by the board.

### UI-BRD-6 — The tree groups base elements by group, blocks by domain and screens by layout
- **kind:** req
- **depends:** UI-BRD-5, UI-ENT-2, UI-ENT-4, UI-STR-10, UI-STP-6

The tree has three branches in this order: base elements, blocks and screens. Under `base` and `blocks` an entity stands under the `group` of the discovery entry (UI-ENT-2, UI-STR-10); a block with no group stands under the name of its feature, which the path gives.
Under `screens` a screen stands under the layout its passport names in `layout` (UI-STP-6), and the layout itself is the first line of its branch. A screen whose `layout` names no layout entity stands under that name with the mark `missing layout`.
An entry with no level of the four, which only an entry with a problem can be (UI-ENT-4), stands in a fourth branch `unplaced`.
Names are sorted in byte order at every depth, and each leaf is a link to the page of the entity.

### UI-BRD-7 — An entity page shows the entity in all its resolved states, in the passport order
- **kind:** req
- **depends:** UI-BRD-5, UI-BRD-10, UI-ENT-3, UI-STP-11

For each state of the resolved `states` of the entry (UI-ENT-3) the page has one block: the state name, then the preview of its sample (UI-BRD-10), so a state inherited through `extends` shows the sample of the entity it comes from. The page also states the level, the group, the route of a screen and the `id` of a base element or a block.
A state is previewed once, whatever the number of its links.

### UI-BRD-8 — "Built from" lists what the template uses, and "used in" lists the entities whose template uses this one
- **kind:** req
- **depends:** UI-BRD-5, UI-SCK-1, UI-SCK-2, UI-STP-6, UI-STP-7

"Built from" is the `uses` list of the composition record (UI-SCK-2) of the entity, "used in" is its inverse over all entities; each line is a link to the page of the other entity with its level, both sorted by path. Neither reads the `builtFrom` of a passport, so a passport that disagrees with its template is shown as the template says.
A layout holds its screens through a slot and not through a use (UI-SCK-2), so the screens that name it in `layout` (UI-STP-6) are listed in its "used in" as the screens of the layout, and the layout in the "used in" of a screen. A list with no line shows `none`.

### UI-BRD-9 — The platform of an entity follows from its samples, never from a setting
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-10, UI-BRD-12, UI-SCK-1, UI-STP-11

A state whose sample file ends in `.html` is a web state (UI-BRD-10) and one that ends in `.sample.tsx` a React Native state (UI-BRD-12). A sample with another extension gets the line `no preview for this file kind` with a link to the copied file, and never stops the build.
A root may hold both kinds, as for the composition adapters (UI-SCK-1).

### UI-BRD-10 — A web state is its HTML sample in a frame, and the board has no renderer of its own
- **kind:** req
- **depends:** UI-BRD-5, UI-BRD-9, UI-STP-11

The preview of a web state is a frame whose source is the copied HTML sample (UI-BRD-5), so the sample is drawn by the viewer's browser from the same stylesheets and files as the screenshot comparison reads. The board never draws a sample into an image and never rewrites the sample's own markup.
A sample that links the generated `<name>.inline.css` copy shows the icons it shows in a mockup, since the copy is one of the copied files; a board builds no copy itself.

### UI-BRD-11 — An entity with a problem is listed with the problem and no preview, and a state whose sample is not copied shows `sample missing`
- **kind:** req
- **depends:** UI-BRD-3, UI-BRD-5, UI-BRD-7, UI-ENT-3, UI-ENT-4, UI-STP-8

An entry that has a problem (UI-ENT-4) has its page and its tree line, marked with the problem code, and the page lists each `{code, reason}` where the states would stand. Its resolved keys are null (UI-ENT-3), so it shows no state and no preview.
An entity with no problem always has a resolved state, since the passport check leaves none without one (UI-STP-8). A state whose sample is not among the copied files of UI-BRD-5, for example a sample outside the `design/` subfolders and the root `design` folder, shows `sample missing` with the pointer as written and no preview.

### UI-BRD-12 — A React Native state is the story of its sample in the consumer's built Storybook, which `--storybook` names
- **kind:** req
- **depends:** UI-BRD-3, UI-BRD-5, UI-BRD-9, UI-BRD-15, UI-RN-16, UI-RN-17

The preview of a React Native state is a frame onto the story of its `*.sample.tsx` in the Storybook that the consumer built with react-native-web (UI-RN-17), found by the story name rule of `ui-rn-renderer.cjs` (the sample's repository path as the name of the story), so the board reuses that lookup and draws nothing itself. The stories of the samples of base elements and blocks are those of `.ui-rn-samples`; those of screens and layouts are plain stories of `.ui-board-samples` that `ui-board.cjs stories` writes (UI-BRD-15), so the screenshot jobs never read a screen or layout sample.
`--storybook <dir>` is the directory of that build; the board copies it below `storybook/` and the frames point into the copy. A React Native state when no `--storybook` is given, or when the build has no story of the sample, is exit 2 with the sample's path on standard error.

### UI-BRD-13 — A screen is shown inside its layout, in the first state of the layout
- **kind:** req
- **depends:** UI-BRD-7, UI-BRD-10, UI-BRD-14, UI-BRD-15, UI-STP-6, UI-STP-7

On the page of a screen each state is previewed inside the layout its passport names (UI-STP-6), in the first resolved state of that layout (UI-STP-7). The page of a layout previews each state of the layout alone, with its slot for screens empty.
A screen state is previewed alone with the line `no layout` when its layout is missing, when its layout has no resolved state, when the layout's first-state sample file is missing, or when the kinds of the two samples differ (a web one and a React Native one). The wrapping is built by UI-BRD-14 for a pair of web states and by UI-BRD-15 for a pair of React Native states.

### UI-BRD-14 — A web layout sample marks its slot for screens with `data-ui-slot`, and the board puts the screen's frame in that element
- **kind:** req
- **depends:** UI-BRD-10, UI-BRD-13, UI-STP-7

The slot for screens is the slot of the layout passport whose `blocks` is empty (UI-STP-7). The layout sample carries the attribute `data-ui-slot="<slot name>"` on exactly one element, which the board finds by its start tag and its end tag.
For each state of the screen the board writes `composed/<screen path>/<state>.html`: the layout sample with the content of the marked element replaced by a frame onto the copied screen sample, and a `<base>` element so that the relative links of the layout sample still reach the copied files.
A layout sample with no marker, or with two, shows the layout state and the screen state side by side with the line `no slot marker`, and the build prints before its last line the line `ui-board: <layout path>: [slot-marker] <n> data-ui-slot markers in <sample file>, expected one`, with the layout's entity path and `<n>` the count found.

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
- **depends:** UI-BRD-1, UI-BRD-5, UI-BRD-7, UI-BRD-14

Every page and every composed page carries no time, no host or absolute path, no random value and no build number, and uses LF line ends; every list is sorted in byte order, as the other scripts of the layer sort theirs, and a sibling follows the order of the passport only where UI-BRD-7 says so.
The copied files are byte copies, so the whole output tree, the marker file included, is identical for the same input tree; a copied Storybook build is the consumer's own and is not claimed identical.

### UI-BRD-17 — The CI job `ui-web-board` builds the board on merge request and default-branch pipelines and exposes it on the merge request
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-2, UI-BRD-18, UI-BRD-20, UI-LAY-3, TOOL-IMG-2

`.claude/stack/ui-web/ci/ui-web-board.yml` defines `ui-web-board` in the `verify` stage on the base image, running `node .claude/stack/ui/tooling/ui-board.cjs build` from the repository root. It needs only Node and is blocking and interruptible. The job belongs to the web layer, so a project that selects the React Native layer and not the web layer never receives it; no rule of the job looks at the files of the tree to tell the platforms apart.
Its `rules:` are a merge request pipeline, filtered as UI-BRD-20 says, and a push to the default branch with no filter. It publishes the output directory as a job artifact with `expose_as`, so GitLab lists the board among the merge request's job artifacts; the board's `index.html` is opened from that listing. Which view the instance gives an HTML artifact is the instance's own, and is not checked here.

### UI-BRD-18 — The CI job `ui-react-native-board` installs the consumer's dependencies, builds its Storybook with the generated stories and then the board
- **kind:** req
- **depends:** UI-BRD-12, UI-BRD-15, UI-BRD-17, UI-BRD-21, TOOL-IMG-4

`.claude/stack/ui-react-native/ci/ui-rn-board.yml` defines `ui-react-native-board` with the rules, the artifact and `expose_as` of UI-BRD-17 and the input list of UI-BRD-21, on the image of the layer. It runs `ui-rn-samples.cjs`, `ui-board.cjs stories`, the Storybook build of the layer's other jobs, and `ui-board.cjs build --storybook <build dir>`.
The dependencies are installed as the screenshot job installs them, and Storybook and react-native-web are the consumer's own, as for that job.

### UI-BRD-20 — On a merge request pipeline `ui-web-board` runs only when a path it reads changes, and on a default-branch push it runs always
- **kind:** req
- **depends:** UI-BRD-17, CI-FP-1, CI-FP-2, CI-FP-3, CI-FP-4

The merge-request-event rule of `ui-web-board` matches only when the merge request changes a path of its input list, compared with the default branch (CI-FP-1); the push rule carries no filter (CI-FP-3).
The machinery part, not overridable (CI-FP-2): `.claude/stack/ui-web/ci/ui-web-board.yml`, `.claude/stack/ui/**/*`, `.gitlab-ci.yml` and `**/tsconfig*.json`, since the composition parser resolves the imports of a template through the project's TypeScript configuration and its `extends` chain. The job installs nothing, so it has no package manifest or lock file.
The layout-dependent part is three variables with defaults, set by a consumer in the hook `.ui-web-board-project` (CI-FP-4): `UI_WEB_BOARD_DESIGN_INPUT` `src/**/design/**/*`, `UI_WEB_BOARD_GLOBAL_INPUT` `design/**/*`, and `UI_WEB_BOARD_SOURCE_INPUT` `src/**/*`, the code the templates are read from. A path the job might read is in the list.

### UI-BRD-21 — On a merge request pipeline `ui-react-native-board` runs only when a path of the screenshot job's list or of its own fragment changes
- **kind:** req
- **depends:** UI-BRD-18, UI-BRD-20, UI-RN-25, UI-RN-65, CI-FP-1, CI-FP-2, CI-FP-3

The filter and the push rule are those of UI-BRD-20, with the input list of `ui-react-native-screenshots` (UI-RN-25, UI-RN-65): its machinery paths, the layer's own, the package manifests, the lock files and the Storybook and build configuration files, and its variables `UI_RN_STYLE_INPUT`, `UI_RN_TOKENS_INPUT`, `UI_RN_DESIGN_INPUT` and `UI_RN_SOURCE_INPUT` with their defaults, overridden in the hook `.ui-react-native-board-project`.
The list also names `.claude/stack/ui-react-native/ci/ui-rn-board.yml`, and the CI-FP-2 rule that it errs wide holds.

### UI-BRD-19 — Publishing the board of the default branch is the consumer's own, and the layer ships no job for it
- **kind:** info
- **depends:** UI-BRD-17, UI-BRD-18

The default-branch pipeline runs the board job (UI-BRD-17, UI-BRD-18), so a consumer's own job can take its artifact with `needs: [<job>]` and put it where the consumer serves its reports. The layer ships no job, no variable and no setting for that step, and names no static server.
