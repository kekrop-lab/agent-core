### UI-WEB-25 — A web baseline is the approved rendering of one state sample and lies where UI-SCB-1 says
- **kind:** req
- **depends:** UI-PAL-6, UI-SCB-1, UI-WEB-283

The baselines of the web layer lie and are judged as UI-SCB-1 says: `design/baselines/<state>.png` in the folder of the entity of a base element or a block. Each is the PNG rendering, by the renderer of this layer, of the sample that the state names (UI-PAL-6). The Designer's samples are the only source of a baseline; a component is compared with it and never defines it. The baseline of a screen or layout state is of another kind, UI-WEB-283.

### UI-WEB-26 — Baselines are produced only in the CI image, and the checking script never writes one
- **kind:** req
- **depends:** UI-WEB-25, UI-WEB-21, UI-SCB-2

`node .claude/stack/ui-web/tooling/ui-web-screenshots.cjs` runs the engine of UI-SCB-2: it has no option that writes a baseline, its `compare` command refuses an `--out` inside the `design/baselines` folder of an entity (exit 2), and it writes the proposed baselines, the story images and the difference images to `--out` as UI-SCB-2 says, a proposed baseline as `<ID>/<state>.png`.
A pixel-exact image of one machine differs from another's in fonts and rendering, so a baseline from a local run is never valid; the render command for the Designer's own check is UI-WEB-21.

### UI-WEB-27 — The captured region is the first element tagged with the element ID, in a sample and in a story alike
- **kind:** req
- **depends:** UI-MCK-5, UI-WEB-25, UI-WEB-295, UI-WEB-296

The image of a sample or of a story is the extent (UI-WEB-295) of the first element in document order whose `data-ds` value is `<ID>` or `<ID>@<version>` (UI-MCK-5), grown by 8 CSS px on every side and clamped to the page, cropped from a page rendered at the `viewport` size. A sample or story page without such an element is reported as `NO-ROOT`.
The 8 CSS px outset is the same in a sample and in a story, and is a constant of the layer, not a config key. It holds a usual focus ring outside the box (an `outline` or an outset `box-shadow`, width plus offset within 8 CSS px), so a `focus` baseline shows it whole. At the page edge the region stops there, so the image is smaller than the extent plus twice the outset.
So a sample is an HTML file whose element carries the tag, and a component renders the Designer's markup including it; beyond the extent and the outsets (UI-WEB-296), the page margins and the surroundings of the element never count.

### UI-WEB-65 — A story is given at most 10 s after `sb-show-main` for its root element, and `NO-ROOT` means the root is still absent after that wait
- **kind:** req
- **depends:** UI-WEB-27

A story page counts as present once Storybook marks it with the class `sb-show-main`, but that class appears when the story starts to mount, not when its component has rendered. So after the class the story is given at most 10 s for the root element of UI-WEB-27 to appear, a fixed bound with no variable and no config key behind it, in the screenshot renderer and in the accessibility gate alike.
`NO-ROOT` means the root is still absent after that wait, so a story that never renders its root stays `NO-ROOT`, bounded at about 10 s, and is never a pass.

### UI-WEB-28 — Rendering is made deterministic, and the comparison allows a bounded tolerance
- **kind:** req
- **depends:** UI-WEB-27, UI-WEB-3, UI-PSL-3

The page is rendered at a device scale factor of 1 with animations and transitions disabled, the text caret hidden and the pseudo-locale off, after the fonts and images have loaded. The pseudo-locale toggle button (UI-PSL-3) is hidden too, so it never lands in an image, whichever pixels the element's box covers. Fonts come from files of the repository and not from the machine, so the same sources give the same pixels in the CI image.
Two images are equal only when they have the same size, every channel of every pixel differs by at most `channelTolerance` levels, and at most the share `pixelTolerance` of the pixels differ at all (both keys of UI-WEB-3). With both keys 0 the comparison is exact, a single differing pixel being a difference. A difference of size, or an image that cannot be decoded, is a difference whatever the tolerance.

### UI-WEB-578 — Lazy images are loaded with no scroll before a capture or a check, and the wait for images is bounded
- **kind:** req
- **depends:** UI-WEB-28, UI-WA-47

Before a page or a story is captured or checked, by the screenshot renderers of the web and React Native layers, by `ui-web-shot` and by the accessibility gates, every `<img>` with `loading="lazy"` that has not loaded is loaded wherever it stands, with no scroll, and its attribute is afterwards as before. So a whole-page capture shows a lazy image below the fold.
The images meant here are those of the page's own document: its `<img>` elements and those its stylesheets draw with `mask-image`, `-webkit-mask-image` or `background-image`. Images inside shadow roots and in child frames are neither loaded nor waited for.
The wait for these images is bounded by a fixed time. When it runs out, the capture or the check goes on without the image, as with one that failed to load.
That bound is of this wait alone: a screen state with no `setup` still needs an idle network (UI-WA-47), so there a request that never ends stays `SCREEN-FAILED - screen <id> settle`.

### UI-WEB-29 — A run compares each sample with its baseline and each state story with the same baseline
- **kind:** req
- **depends:** UI-PAL-6, UI-LNK-11, UI-WEB-18, UI-WEB-25, UI-WEB-28, UI-WEB-31, UI-WEB-99, UI-WEB-269, UI-WEB-275, UI-WEB-282, UI-WEB-567

The `compare` command takes the elements that `select` printed (UI-WEB-31). For each of them, for each state of its current spec that has a visual (UI-WEB-567), resolved for a derived element (UI-WEB-99): the rendering of the state's sample is compared with the baseline, and, for each component that declares the element, the image of its story with that `ds` and `state` (UI-WEB-18) is compared with the same baseline.
So a component equals the Designer's sample through the baseline. A state whose baseline is absent compares no story, because there is nothing to judge it against; its story is still rendered for the geometry rules (UI-WEB-275). A combination that a story names is compared besides, as UI-WEB-269 says. The state stories of the screens and layouts of the run are compared with baselines of their own entities, as UI-WEB-282 says.

### UI-WEB-99 — A resolved state of a derived element with no sample of its own is a failing `MISSING-SAMPLE` finding
- **kind:** req
- **depends:** UI-PAL-10, UI-PAL-11, UI-PAL-12, UI-PAL-22, UI-WEB-29, UI-WEB-30, UI-WEB-440, UI-WEB-567

For an element that extends another (UI-PAL-10), `compare` enumerates every resolved state (UI-PAL-11) that has a visual (UI-WEB-567) and renders each from the element's own sample, never from the base's (UI-PAL-12). A resolved state for which the element's own `states` give no sample, an inherited state the element does not redefine, prints `MISSING-SAMPLE <ID> <state>`.
The line fails the run like the other findings of UI-WEB-30 (exit 1), and such a state is neither rendered nor compared with a baseline or a story.
An inherited state that the element drops with `dropStates` (UI-PAL-22) is not a resolved state, so it is no state without a sample of its own and gives no `MISSING-SAMPLE` (UI-WEB-440).

### UI-WEB-100 — `select` takes a derived element for any change in its resolved styles, but for a sample only its own
- **kind:** req
- **depends:** UI-PAL-10, UI-PAL-11, UI-PAL-12, UI-WEB-31, UI-WEB-99, UI-RN-21

Among the files of UI-WEB-31 that make an element one of the run, for an element that extends another (UI-PAL-10) the `styles` file is any file of its resolved `styles` (UI-PAL-11), so a changed stylesheet of the base selects the derived element too.
Its sample file is a sample of its own `states` only, never a sample of the base (UI-PAL-12, UI-WEB-99). The `select` of UI-RN-21 follows the same rule.

### UI-WEB-30 — Findings are printed one per line in a fixed order, and a clean run prints one OK line
- **kind:** req
- **depends:** UI-WEB-27, UI-WEB-28, UI-WEB-29, UI-WEB-62, UI-WEB-99, UI-WEB-125, UI-WEB-267, UI-WEB-268, UI-WEB-270, UI-WEB-271, UI-WEB-277, UI-WEB-284, UI-WEB-298, UI-WEB-568, UI-WEB-570, UI-WEB-686

The findings of `compare` are `MISSING-BASELINE <ID> <state>`, `STALE-BASELINE <ID> <state>` (the sample's rendering differs from the baseline beyond the tolerance of UI-WEB-28; the end of the line is UI-WEB-271), `MISMATCH <component> <ID> <state>` (the story's image differs from the baseline), `MISSING-STORY <component> <ID> <state>`, `NO-ROOT <file> <ID> <state>`, `MISSING-SAMPLE <ID> <state>` (UI-WEB-99), `UNDECLARED-STATE <file> <entity> <state>` (UI-WEB-125), `UNCOMPOSABLE-COMBINATION <ID> <token> <reason>` (UI-WEB-270) and `GEOMETRY <rule> <file> <entity> <state> <detail>` (UI-WEB-277). For a combination (UI-WEB-267) `<state>` is its token (UI-WEB-268). Screens, layouts: UI-WEB-284. Also UI-WEB-568, UI-WEB-570, UI-WEB-686.
All print, sorted by line text in byte order, with exit 1. With none the output is `ui-web-screenshots: OK (<N> images)`, N the number of images compared, and exit 0. Exit 2 is a usage error or a bad config, or a `shotOutset` that UI-WEB-298 calls invalid.
### UI-WEB-290 — In a run without `--release` two findings of UI-WEB-30 are printed as non-failing debt lines
- **kind:** req
- **depends:** UI-WEB-30, UI-WEB-62

In a run without the flag `--release` two findings are printed as non-failing debt lines (UI-WEB-62).

### UI-WEB-271 — A `STALE-BASELINE` line of images of the same size ends with `max-delta` and `pixels`, and one of a difference of size or an undecodable image carries neither
- **kind:** req
- **depends:** UI-WEB-28, UI-WEB-30

For images of the same size the `STALE-BASELINE` line of UI-WEB-30 ends with ` max-delta=<D> pixels=<K>`, D being the largest channel difference in levels and K the number of differing pixels. For a difference of size or an undecodable image the line carries neither.

### UI-WEB-62 — In a run without `--release` a `MISMATCH` and a `MISSING-STORY` of a component that declares an older version are printed as non-failing debt lines
- **kind:** req
- **depends:** UI-WEB-30, UI-WEB-34, UI-WEB-53, UI-WEB-61, UI-WEB-268, UI-WEB-269

Two exceptions to the findings of UI-WEB-30, in a run without the flag `--release`: a `MISMATCH` of a component that declares an older version of the element is printed as the non-failing `DEBT-MISMATCH` line of UI-WEB-53, and a `MISSING-STORY` of such a component as the non-failing `DEBT-MISSING-STORY` line of UI-WEB-61. The first holds for a combination story as for a state story, with the token of UI-WEB-268 in the state field (UI-WEB-269); a combination has no `MISSING-STORY` (UI-WEB-269).
With `--release` (UI-WEB-34) neither exception applies, and both findings are failing.

### UI-WEB-53 — A mismatch of a component that declares an older version of the element is a non-failing DEBT-MISMATCH line, except in the release run
- **kind:** req
- **depends:** UI-LNK-27, UI-WEB-30, UI-WEB-34

In a run without the flag `--release`, a `MISMATCH` whose component declares the element at a plain-integer version below the element's current version (the `DEBT` condition of UI-LNK-27, judged by the same parser of `ui-linkage.cjs`) is printed instead as `DEBT-MISMATCH <component> <ID>@<declared> <state>, current version is <current>`. It sits in the same sorted list, is not a failure and does not change the exit status, so a run with only such lines prints the OK line of UI-WEB-30 and exits 0.
Any other `MISMATCH`, in particular one of a component that declares the current version, and every other finding are unchanged. With `--release` (UI-WEB-34) the exception does not apply: the same mismatch is an ordinary failing `MISMATCH`.

### UI-WEB-61 — A missing story of a component that declares an older version of the element is a non-failing DEBT-MISSING-STORY line, except in the release run
- **kind:** req
- **depends:** UI-LNK-27, UI-WEB-30, UI-WEB-34, UI-WEB-53

In a run without the flag `--release`, a `MISSING-STORY <component> <ID> <state>` whose component declares the element at a plain-integer version below the element's current version (the `DEBT` condition of UI-LNK-27, judged by the same parser of `ui-linkage.cjs` as the `DEBT-MISMATCH` of UI-WEB-53) is printed instead as `DEBT-MISSING-STORY <component> <ID>@<declared> <state>, current version is <current>`. It sits in the same sorted list, is not a failure and does not change the exit status, so a run with only debt lines prints the OK line of UI-WEB-30 and exits 0.
Any state without a story counts, not only a state added since the declared version: the palette keeps no per-version state history, as for UI-WEB-53, and the release run catches the rest. With `--release` (UI-WEB-34) the exception does not apply: the same finding is an ordinary failing `MISSING-STORY`.

### UI-WEB-63 — A `MISSING-STORY` of a component at the current version or at a declaration `DEBT` does not cover, and every `NO-ROOT`, stay failing in every run
- **kind:** req
- **depends:** UI-LNK-27, UI-WEB-30, UI-WEB-61, UI-WEB-125, UI-RN-20, UI-WA-46, UI-RNA-11

A `MISSING-STORY` of a component that declares the current version of the element, or a declaration the `DEBT` condition of UI-LNK-27 does not cover (`STALE`, `NEWER`, a non-integer version), is an ordinary failing `MISSING-STORY` in every run, as is every other finding of UI-WEB-30. `NO-ROOT <file> <ID> <state>` stays failing in every run: a story that exists but renders no tagged element is not catch-up debt. So does `UNDECLARED-STATE` (UI-WEB-125).
The `DEBT-MISSING-STORY` line of UI-WEB-61 comes from the cores shared by the gates, so it covers the screenshot compare of the web leg and of the react-native-web leg (UI-RN-20) and the accessibility scans (UI-WA-46, UI-RNA-11).

### UI-WEB-125 — A story whose `state` names no state declared for its entity is a failing `UNDECLARED-STATE` finding
- **kind:** req
- **depends:** UI-ENT-3, UI-PAL-11, UI-WEB-18, UI-WEB-29, UI-WEB-30, UI-WEB-62, UI-BRD-29, UI-WEB-267, UI-WEB-272, UI-WEB-568

`compare` prints `UNDECLARED-STATE <file> <entity> <state>` for a story whose `state` is not a state declared for the entity the story names: `<file>` is the story file as in `NO-ROOT`, `<entity>` is the element ID for a story with `ds` (UI-WEB-18) and the entity `path` for a story with `screen` and no `ds` (UI-BRD-29), and `<state>` is the story's `state`. A combination story (UI-WEB-267) is judged as UI-WEB-272 says.
The states declared for an element are the resolved states of its current spec (UI-PAL-11), those with `noVisual` included (UI-WEB-568); for a screen or a layout they are the resolved `states` of its passport (UI-ENT-3). A story that names a `ds` or a `screen` matching no element, screen or layout of the project has no declared state, so its `state` is undeclared.
The line is a finding of UI-WEB-30, sorted with the others, and fails the run (exit 1) whenever it is reported, with and without `--release`; it is never a debt line (UI-WEB-62).

### UI-WEB-126 — A run without `--release` judges for `UNDECLARED-STATE` only the stories it opens or takes from the store, the release run judges every story of the build
- **kind:** req
- **depends:** UI-BRD-24, UI-WEB-32, UI-WEB-34, UI-WEB-99, UI-WEB-125, UI-WEB-286, UI-WEB-292, UI-WEB-642

A run without the flag `--release` judges for UI-WEB-125 only the stories it already opens or takes from the store (UI-WEB-642): the stories of the components of the run's selected elements, and the stories of the screens and layouts that the run selects (UI-WEB-286); it renders no story for this check alone, so the stories of a component of a selected element are judged only when the run rendered or took them: when every state of the element is skipped (`MISSING-SAMPLE`, UI-WEB-99, or a `NO-ROOT` of its sample) no story of that component is rendered and none is judged. With `--release` (UI-WEB-34) it judges every story entry of the built Storybook, whose parameters are read as UI-WEB-292 says (the entries found as UI-BRD-24 finds them), the same split as for `MISSING-STORY`. A run that ends at once (UI-WEB-32) reads no story.

### UI-WEB-127 — The `UNDECLARED-STATE` check judges only a story that has a `state` and a `ds` or a `screen`, and is web-only
- **kind:** req
- **depends:** UI-BRD-24, UI-BRD-29, UI-WEB-18, UI-WEB-125, UI-WEB-126, UI-WEB-267, UI-WEB-273, UI-WEB-275, UI-WEB-282

A story with both `ds` and `screen` is an element story and its `screen` is ignored; a story with neither is no state story and is not judged. A story with `ds` or `screen` but no `state` is no state story (UI-WEB-18): it is not judged, prints no line and is compared with no baseline, because it names no state. A `state` that is an array of strings is judged in a story with `ds` as UI-WEB-125 says, and so is a string holding `,` (UI-WEB-273); in a story with `screen` and no `ds` it is no state, so that story is not judged (UI-WEB-267). A story with `screen` and a string `state` is read for this check, judged by the geometry rules (UI-WEB-275) and, when its screen or layout is selected, compared with the baseline of its entity at each configured width (UI-WEB-282).
The check belongs to the web layer: the react-native screenshot job does not run it and prints no `UNDECLARED-STATE` line.

### UI-WEB-31 — A merge request run covers the elements of the affected components and the elements whose own files changed
- **kind:** req
- **depends:** UI-AFF-4, UI-AFF-18, UI-LNK-11, UI-WEB-29, UI-WEB-39, UI-WEB-286

The script's `select` command, given `--target <ref>` or `--full`, prints the elements of the run, one ID per line in byte order. With `--target` it runs `ui-affected.cjs` with that ref. The elements of the run are every element declared by a component the verdict lists, plus every element whose spec file, `styles` file or sample file is among the files that differ from the target, plus those of UI-WEB-39; with a `full run` verdict, and with `--full`, every element of the palette.
`select` also names the screens and layouts of the run, by the rules of UI-WEB-286.
The second part covers a new or restyled element that no component declares yet, whose baselines the Designer needs and the affected selection (which lists components) cannot name.

### UI-WEB-32 — A run with no element ends at once, before Storybook is built and before a browser starts
- **kind:** req
- **depends:** UI-AFF-4, UI-WEB-31, UI-WEB-39, UI-WEB-288

When the verdict is `none` and no element file changed and no case of UI-WEB-39 applies, the set of UI-WEB-31 is empty and, as UI-WEB-288 says, so is the set of screens and layouts: `select` prints the single line `ui-web-screenshots: skipped (no affected element)` and exits 0, and the job ends green without building Storybook or starting a browser.
`select` is Node-only and takes seconds; the expensive steps follow it and only run for a non-empty set.

### UI-WEB-33 — The job `ui-web-screenshots` runs on merge request pipelines that change one of its inputs, and is blocking
- **kind:** req
- **depends:** UI-WEB-23, UI-WEB-31, UI-WEB-32, UI-WEB-42, UI-WEB-67, UI-WEB-573, UI-WEB-574, UI-WEB-575, UI-WEB-577, UI-WEB-653

`.claude/stack/ui-web/ci/ui-web-screenshots.yml` defines `ui-web-screenshots` with `rules:` entries for merge-request-event and default-branch push pipelines (UI-WEB-67), in the `verify` stage and `interruptible`. It runs `select` with the merge request's target branch (UI-WEB-31) and ends there when the set is empty (UI-WEB-32); otherwise, unless UI-WEB-653 applies, it installs the consumer's dependencies (UI-WEB-42), then builds Storybook with the command resolved below and runs `compare`.
The fragment sets no default for `UI_WEB_STORYBOOK_BUILD`; the job script resolves the command, and every job of the layer that builds Storybook does the same: the non-empty value the consumer set, as written; else the build script that a vendored platform layer supplies (UI-WEB-573, read as UI-WEB-577 says, refusals UI-WEB-574 and UI-WEB-575); else `npx storybook build -o storybook-static`. The output directory is `storybook-static` in every case.

### UI-WEB-68 — The job `ui-web-screenshots` publishes its `--out` directory as a job artifact whether it passes or fails
- **kind:** req
- **depends:** UI-WEB-33

The artifact is the directory the job's `compare` run writes to, published on a green job and on a red one alike.

### UI-WEB-128 — On a default-branch pipeline `ui-web-screenshots` also publishes the Storybook it built, with the expiry of its other artifacts
- **kind:** req
- **depends:** UI-BRD-50, UI-WEB-33, UI-WEB-68, UI-WEB-697

On a push to the default branch the job's artifacts also hold `storybook-static`, the build of UI-WEB-33, on a green job and on a red one alike; the board job of the same pipeline takes it (UI-BRD-50). The build shares the one expiry of the job's artifacts, the 14 days of the `--out` directory of UI-WEB-68, because GitLab keeps one expiry per job's artifacts. A merge request pipeline and a release pipeline publish no Storybook build: the job removes `storybook-static` when it ends in every mode except that push, whatever the outcome.
The job builds this Storybook with or without this rule in the same way, so the rule changes no result of `compare`. With `storybookSourceMaps` false the published build holds no source map (UI-WEB-697).

### UI-WEB-129 — On a default-branch pipeline a `ui-web-screenshots` that builds no Storybook because there is nothing to compare leaves the marker `no-storybook.txt` in its `--out` directory
- **kind:** req
- **depends:** UI-BRD-57, UI-WEB-32, UI-WEB-68, UI-WEB-128

On a push to the default branch, when the job ends without a Storybook build because no element needs comparing (the run with no element of UI-WEB-32, a project that has no element yet), it writes the file `no-storybook.txt` into its `--out` directory (UI-WEB-68), whose first line states that reason, and the job succeeds as it does today. The file is published with the other artifacts.
A job that built Storybook, or whose Storybook build failed, writes no marker, so the marker never stands for a build that was expected. The board job reads the marker as UI-BRD-57 says.

### UI-WEB-34 — The job `ui-web-screenshots-release` runs the full set on the release checkpoint pipelines
- **kind:** req
- **depends:** UI-AFF-18, UI-WEB-33, UI-WEB-53, UI-WEB-61

The same fragment defines `ui-web-screenshots-release`, running `select --full` and `compare --release` on a push to the release branch (`chore/release-v<X.Y.Z>`) and on the release tag (`v<X.Y.Z>`), and never on a merge request or a task branch. It publishes the same artifact.
The flag `--release` is the only way the run learns it is a release run, never an environment variable: with it, a mismatch or a missing story of a component that declares an older version of the element is a failing `MISMATCH` or `MISSING-STORY`, not the `DEBT-MISMATCH` of UI-WEB-53 or the `DEBT-MISSING-STORY` of UI-WEB-61, so a debt the merge requests tolerated cannot pass the checkpoint.
A finding of this run is a defect of the release and is handled by the existing mechanism for a red release run.

### UI-WEB-35 — Both screenshot jobs run in one image, chosen by a variable whose default is the layer image of the recorded Playwright version
- **kind:** req
- **depends:** UI-WEB-22, UI-WEB-30, UI-WEB-33, UI-WEB-34, TOOL-IMG-3, TOOL-IMG-6

The image comes from the variable `UI_WEB_IMAGE`, which a consumer sets in the project hook of the job; its default is the image `agent-core-ui-web` (TOOL-IMG-3, TOOL-IMG-6), whose Playwright is the version recorded in UI-WEB-22, with an exact tag and no `latest`. Both jobs use the same value, because a baseline is valid only for the image that rendered it.
Changing the image, or the recorded Playwright version, makes baselines stale (UI-WEB-30); the Designer then commits the proposed ones.

### UI-WEB-36 — The job refuses a configuration under which a change would be screenshotted too little
- **kind:** req
- **depends:** UI-AFF-8, UI-AFF-13, UI-AFF-15, UI-WEB-3

`select` exits 2 with one message naming the key when the affected config (`.claude/ui-affected.json`) does not cover the `tokens` directory of the web config by an entry of its `tokens` key, or the `style` directory by an entry of its `roots` key.
So a token change is always a full run, and a style layer file that no element lists is an unclassified path under a root and also a full run, never a silent `none`.

### UI-WEB-37 — Reset and font files of the style layer are declared as the global base by the consumer
- **kind:** info
- **depends:** UI-AFF-12, UI-AFF-28, UI-WEB-36, UI-WEB-73, UI-AFF-32, UI-AFF-34

Which style layer files every element renders on (a reset, the fonts) is the project's declaration alone (UI-AFF-12), so the script cannot check it. A consumer lists them under `globalBase` of `.claude/ui-affected.json`; a style layer file not listed there and not named by any element is still a full run, through UI-WEB-36.
A changed story file seeds the components it imports, and yields a full run only when it reaches none (UI-AFF-28).
The self-hosted fonts and the small base of the global stylesheets (UI-WEB-73) are named under this `globalBase`; the tokens stay under the `tokens` key, and no second list of global stylesheets is introduced.
The documented setup also lists the Storybook configuration directory `.storybook/` under `globalBase`, because a preview or main configuration restyles every story and lies under no UI root, so nothing else would select anything for it. A story helper there (UI-AFF-32) selects less (UI-AFF-34).

### UI-WEB-38 — The Designer fetches the proposed baselines from the job artifact and commits them in its design Task
- **kind:** info
- **depends:** UI-WEB-26, UI-WEB-30, UI-WEB-34, UI-WEB-53, MCP-WI-32, UI-SCB-1, UI-SCB-2, UI-WEB-141, UI-WEB-268

A red `MISSING-BASELINE` or `STALE-BASELINE` is cleared by copying each proposed baseline `<ID>/<state>.png` of the job artifact (UI-WEB-26) to `design/baselines/<state>.png` in the entity folder of the element `<ID>` (UI-SCB-1, UI-SCB-2), and committing them. A proposed baseline of a combination is `<ID>/<token>.png` and is committed as `design/baselines/<token>.png` the same way (UI-WEB-268). Nothing pushes them automatically. The artifact is that of the full job or that of the on-demand job (UI-WEB-141).
A `MISMATCH` is cleared by changing the component, never by replacing a baseline: only the Designer's samples define a baseline. The exception is a `DEBT-MISMATCH` (UI-WEB-53) on a merge request: changing the component is the catch-up work of a later Task, which `item_close` requires to exist when the design Task closes (MCP-WI-32). The release run (UI-WEB-34) accepts no such line.

### UI-WEB-39 — A change to the web config or to a baseline file also selects elements
- **kind:** req
- **depends:** UI-AFF-19, UI-WEB-3, UI-WEB-25, UI-WEB-31, UI-SCB-3, UI-WEB-286, UI-WEB-699

A changed `.claude/ui-web.json` (UI-WEB-3) selects every element of the palette, like a configuration file of the affected selection (UI-AFF-19): a new `viewport` or `style` can alter every image, and nothing else sees the change. A change of `storybookSourceMaps` alone selects nothing (UI-WEB-699).
A file changed in the `design/` subfolder of an entity, a baseline of UI-WEB-25 included, selects the element of that entity as UI-SCB-3 says, so a commit of baselines is itself verified. The same changed config also selects every screen and layout (UI-WEB-286). Both rules apply to `select --target` and are read from the files that differ from the target.

### UI-WEB-41 — The `--renderer <module>` flag of `compare` replaces the browser for the layer's own tests, and nothing else can
- **kind:** req
- **depends:** UI-WEB-30, UI-WEB-33, UI-WEB-34, UI-WEB-642

`compare --renderer <module>` loads the named module in place of the real browser. It exists for the tests of the layer only and is documented as such; a relative path is resolved from the current directory.
No environment variable selects a renderer, so a variable of a pipeline or of a project hook cannot turn the blocking check into a stub run. The jobs `ui-web-screenshots` and `ui-web-screenshots-release` never pass `--renderer`: every picture of a CI run, rendered or taken from the store (UI-WEB-642), comes from the real browser.

### UI-WEB-42 — The screenshot jobs install the consumer's dependencies by the lockfile, and refuse two lockfiles or none
- **kind:** req
- **depends:** UI-WEB-22, UI-WEB-32, UI-WEB-33, UI-WEB-34, UI-WEB-653

After `select` found a non-empty set (UI-WEB-32), both screenshot jobs, unless the run ends early (UI-WEB-653), install the consumer's dependencies (the Storybook framework builder) from the one lockfile in the application root (the repository root when `appRoot` is not set), with the frozen flag so the lockfile is never rewritten. This is the only install they run, and the Storybook it provides is the consumer's own, not a pinned one.
- `package-lock.json` runs `npm ci --no-audit --no-fund`;
- `pnpm-lock.yaml` runs `pnpm install --frozen-lockfile`;
- `yarn.lock` runs `yarn install --frozen-lockfile`.
More than one of the three files, or none of them, is a refusal with exit 2: the message names the lockfiles found, or the three that were looked for, and the job never falls back to an unlocked install. A `package.json` without a lockfile is the "none" case.

### UI-WEB-43 — `UI_WEB_INSTALL` replaces the whole install command, and the image carries pnpm and Yarn at the recorded version
- **kind:** req
- **depends:** UI-WEB-22, UI-WEB-33, UI-WEB-42

The variable `UI_WEB_INSTALL`, when set and not empty, is the whole install command of UI-WEB-42, as `UI_WEB_STORYBOOK_BUILD` is the whole build command: no lockfile is looked for, so neither refusal of UI-WEB-42 applies, and the job installs no package manager for it. A consumer sets it in the project hook of the job, for example for a Yarn version other than the recorded one.
When the lockfile chose `pnpm` or `yarn`, the job runs that tool and installs no package manager: the image carries it at the exact version of the README table (UI-WEB-22), never `latest`. The recorded Yarn is a 1.x release, the one whose flag is `--frozen-lockfile`. `npm` is the one shipped with the image's Node and has no row in the table.

### UI-WEB-44 — Playwright comes from the image, Storybook is the consumer's own dependency, and a missing Storybook fails the job before the build
- **kind:** req
- **depends:** UI-WEB-22, UI-WEB-42, UI-WEB-43, TOOL-IMG-3

The image of `UI_WEB_IMAGE` carries `playwright@<version>` of UI-WEB-22 (TOOL-IMG-3) and no Storybook. After the dependency install of UI-WEB-42 the job runs no `npm install`, `pnpm add` or `yarn add`, with or without `UI_WEB_INSTALL` (UI-WEB-43), so the `package.json` and the lockfile of the checkout stay as committed. The Storybook version is the one the consumer's lockfile gives; the layer pins none for CI.
When the dependency tree has no `storybook` package, the job stops before the Storybook build with exit 2 and one line on standard error that names `storybook` as missing and says to add it to the project's dependencies.

### UI-WEB-93 — The jobs that install the consumer's dependencies cache the package manager's download store, never `node_modules`
- **kind:** req
- **depends:** UI-BRD-72, UI-WEB-42, UI-WEB-43, UI-WA-5, UI-RN-48

Every job of the layers `ui-web` and `ui-react-native` that installs the consumer's dependencies by UI-WEB-42 or UI-RN-48 (the screenshot jobs and the accessibility jobs, each with its release job, `ui-web-board` and `ui-web-board-release`, and `ui-react-native-board` and `ui-react-native-board-release`) caches the download store of the package manager the lockfile selects (the npm cache for `package-lock.json`, the pnpm store for `pnpm-lock.yaml`, the Yarn cache for `yarn.lock`), and never `node_modules`. The store directory is inside the project directory, because GitLab caches only paths there. The install command, its frozen flag and the refusals of UI-WEB-42 are unchanged, and `UI_WEB_INSTALL` or `UI_RN_INSTALL` still replaces the whole command (UI-WEB-43); the cache definition does not change with it. A consumer does nothing for this: the cache definition ships in the jobs.

### UI-WEB-96 — The dependency cache has one key per lockfile kind, derived from that lockfile, and a project has one live cache
- **kind:** req
- **depends:** UI-WEB-93, UI-WEB-130

Each job defines three dependency cache entries, `ui-deps-npm`, `ui-deps-pnpm` and `ui-deps-yarn`, because GitLab `cache:key:files` takes at most two files, so one key cannot cover the three lockfiles. Each entry is keyed (`cache:key:files`) from its own lockfile (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`), so a changed lockfile gets a new key, and the key contains neither the job, the branch, the tag nor the merge request.
Only the entry of the lockfile the project has ever holds anything. A project with one lockfile has exactly one live dependency cache, shared by every pipeline and every one of these jobs, and a new branch no longer starts cold. The job that does not take part is named by UI-WEB-130.

### UI-WEB-130 — On a push to the default branch `ui-web-board` neither restores nor uploads the dependency cache, and has a fourth cache entry of its own, the story-map cache
- **kind:** req
- **depends:** UI-BRD-50, UI-BRD-51, UI-WEB-94, UI-WEB-96

`ui-web-board` on a push to the default branch installs nothing (UI-BRD-50), so it neither restores nor uploads the three dependency cache entries of UI-WEB-96 and UI-WEB-94.
`ui-web-board` defines a fourth cache entry besides these three, the story-map cache of UI-BRD-51; it holds no dependency, is keyed by the ref and not by a lockfile, and is no part of the dependency cache of UI-WEB-96.

### UI-WEB-94 — Only the default branch writes the shared dependency cache; every other pipeline only restores it
- **kind:** req
- **depends:** UI-BRD-50, UI-WEB-93, UI-WEB-96, VEN-STK-22

The cache policy of the jobs of UI-WEB-93 is `pull-push` on a pipeline of the default branch and `pull` on every other pipeline: a branch, a merge request and a tag pipeline (the release jobs included) restore the shared cache and never upload it; `ui-web-board` on a push to the default branch installs nothing, so it neither restores nor uploads it (UI-BRD-50). The scheme and the mechanism are those of VEN-STK-22: the policy comes from a variable that `rules:variables` sets, since `cache:rules` does not exist.
The choice is made on the ref the pipeline actually runs for, so it holds in a merge request pipeline too, where the branch variable of the commit is unset.

### UI-WEB-95 — A consumer overrides the cache key and policy of each job through its `.<job>-project` hook
- **kind:** req
- **depends:** UI-BRD-72, UI-WEB-94, UI-WEB-96, VEN-STK-23

The key of UI-WEB-96 and the policy of UI-WEB-94 can be replaced per job in its hook (`.ui-web-screenshots-project`, `.ui-web-a11y-project`, `.ui-web-board-project`, `.ui-react-native-screenshots-project`, `.ui-react-native-a11y-project`, `.ui-react-native-board-project` and the six `-release-project` hooks, among them the two of the board release jobs of UI-BRD-72). GitLab does not merge `cache:` lists, so a hook that sets `cache:` replaces the whole list of the job: a consumer that overrides the key or the policy restates all three entries of UI-WEB-96, paths included. As in VEN-STK-23, a consumer replaces the policy by setting `cache: policy:` literally in the hook, and it then applies to every pipeline, the default branch included; a variable of the policy, set in the hook or as a project variable, does not change the default-branch policy, because the job's `rules:variables` takes precedence over a job variable.

### UI-WEB-97 — The layer recommends a consumer to turn OFF the GitLab setting "Use separate caches for protected branches"
- **kind:** info
- **depends:** UI-WEB-94, VEN-STK-24

The recommendation about the GitLab setting "Use separate caches for protected branches" is that of VEN-STK-24, for the same reason: with it on, the default branch writes the `-protected` archive that an unprotected branch never reads, and UI-WEB-94 does nothing. It is advice, not a check, and agent-core never changes a consumer's project settings. The cache-poisoning path that the setting closes is accepted on the same ground: development is fully controlled, and these jobs publish no package.


### UI-WEB-49 — Before any work, a screenshot or accessibility job compares the Playwright version of its image with the pinned one
- **kind:** req
- **depends:** UI-BRD-72, UI-WEB-22, UI-WEB-33, UI-WEB-34, UI-WEB-35, UI-WEB-124

The screenshot jobs, the accessibility jobs (`ui-web-a11y`, `ui-web-a11y-release`), `ui-web-board` and `ui-web-board-release` are the only jobs of the layer that run Playwright and all run this preflight; the screenshot jobs through `.claude/stack/ui-web/tooling/ui-web-screenshots-job.sh`.
The version of the job is the exact Playwright version of the README table (UI-WEB-22), held by the script; the preflight compares the image with it and installs nothing. The version of the image is read from the tag of the image reference: the value of `CI_JOB_IMAGE`, or of `UI_WEB_IMAGE` (UI-WEB-35) when `CI_JOB_IMAGE` is not set. The tag must be of the form `v<X.Y.Z>`, optionally followed by `-<suffix>`, and the version is `<X.Y.Z>`. A tag whose version part is not exactly `<X.Y.Z>`, such as `v1.2-1.2.3`, is unreadable, never parsed to a shorter version.

### UI-WEB-52 — Why the image version is read from its tag
- **kind:** info
- **depends:** UI-WEB-49

The Playwright version of the job (UI-WEB-49) is the one the browser driver of the layer loads as the package `playwright` from the image. The tag of the image carries that version, and it is the record the job reads; the job does not start a browser to find out. A tag the form of UI-WEB-49 does not match (a digest reference, `latest`, another scheme) gives no version.

### UI-WEB-50 — A version mismatch or an unreadable image tag fails the job at once with one line, exit 2
- **kind:** req
- **depends:** UI-WEB-49, UI-WEB-124

On a mismatch the preflight of UI-WEB-49 writes this one line to standard error and exits 2, with nothing fetched, installed or built (the prefix is the job label, UI-WEB-124):
`ui-web-screenshots: Playwright image version <image-version> does not match playwright package version <package-version>; <variable> chose the image <image-reference>`
When the tag gives no version it exits 2 the same way with this line:
`ui-web-screenshots: no Playwright version can be read from the tag of the image <image-reference> chosen by <variable>; use a tag of the form v<X.Y.Z> or v<X.Y.Z>-<suffix>`
The `<variable>` is the one the preflight read the image reference from, `CI_JOB_IMAGE` or `UI_WEB_IMAGE` (UI-WEB-49). Equal versions let the job go on; nothing is printed.
The first line is the one that replaces an obscure browser-launch failure of a consumer who set `UI_WEB_IMAGE` to another version. The second is a refusal and not a pass: a version that cannot be read is not known to match.

### UI-WEB-124 — `ui-web-board` runs the version preflight as the first line of its script, under its own label
- **kind:** req
- **depends:** UI-WEB-49, UI-WEB-50, UI-BRD-30, UI-BRD-34

The first line of the script of `ui-web-board` is `UI_WEB_JOB_LABEL=ui-web-board sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh preflight`, the mode of UI-WEB-49 that runs the version check alone, before the install and the Storybook build, because the job starts the browser to find the stories of web states (UI-BRD-34).
The prefix of the two lines of UI-WEB-50 is the job label: `ui-web-screenshots` for the screenshot jobs and `ui-web-board` for this job, so a mismatch reads `ui-web-board: Playwright image version <image-version> does not match ...` and exits 2 with nothing installed or built.

### UI-WEB-122 — The key `baselines` of the web config is an unknown key whose message names the migration section
- **kind:** req
- **depends:** UI-WEB-3, UI-RN-66, UI-SCB-1, UI-STR-17

The key `baselines` of the old layout is an unknown key of `.claude/ui-web.json` (UI-WEB-3): the usage error, exit 2, names the key and also the section "Migrating from the old layout" of `stack/ui/README.md` (UI-STR-17), as UI-RN-66 says for the React Native config. The baselines lie where UI-SCB-1 says, so no key says where.

### UI-WEB-217 — The key `boardWidths` of `.claude/ui-web.json` is read and validated by the board only, and the loader of every other job accepts it and ignores it
- **kind:** info
- **depends:** UI-WEB-3, UI-BRD-77, UI-BRD-36, UI-WEB-281

`boardWidths` is the list of widths, in CSS pixels, of the board's width switch of the web pages. Only `ui-board.cjs build` reads it and checks its shape, as UI-BRD-77 says and with the exit 2 of UI-BRD-36; it has no default.
The screenshot, accessibility and embed jobs load the same file and take no meaning from the key: a file with `boardWidths` does not make them fail, whatever its value. The key `screenWidths` (UI-WEB-281) is likewise accepted by every job but the screenshot job. Every other key that is not one of the nine of UI-WEB-3 stays an unknown key, a key `embedCleanup` left in the file included.

### UI-WEB-132 — `compare` renders the samples and the stories with up to `UI_RENDER_WORKERS` pages of one browser, and its findings, files and exit code are those of the serial run
- **kind:** req
- **depends:** UI-WEB-41, UI-WEB-126, UI-WEB-133, UI-WEB-292, UI-WEB-671, UI-RN-72, UI-LAY-8, UI-LAY-9, UI-WEB-631

`compare` of the shared engine (`ui-screenshots-core.cjs`, run by `ui-web-screenshots.cjs` and, for React Native, by `ui-rn-screenshots.cjs`, UI-RN-72) renders every sample of the selected states and the stories of their elements' components from one list (UI-WEB-671), and reads the parameters of the stories as UI-WEB-292 says (with `--release`, of every story of the build, UI-WEB-126), with up to `UI_RENDER_WORKERS` pages (UI-LAY-8) of the one browser the renderer starts, each page in a browser context of its own. A usable kept result replaces a render (UI-WEB-631). With the value 1 the run is the serial one.
The renderer module is the seam (UI-WEB-41): the engine never has more than the worker count of calls to it in flight, and a renderer serves concurrent calls each on a page of its own. A story that several states match is still rendered once, and a sample, a story or a parameter lookup that failed is the same finding or the same exit 2 as in the serial run (UI-LAY-9).
### UI-WEB-133 — The findings, the files and the exit code of `compare` are the same for every `UI_RENDER_WORKERS`
- **kind:** req
- **depends:** UI-WEB-26, UI-WEB-28, UI-WEB-30, UI-WEB-132, UI-LAY-9

The comparison, the findings and their sort (UI-WEB-30), the files written (the rendering, the story image and the diff image of each state, in the paths they had) and the exit code are the same for every legal value, so a baseline is judged the same whatever the count; the settle and the bounds of the renderer (UI-WEB-28) apply to each page on its own.
The tolerance, the baselines and the rule that the script writes no baseline do not change (UI-WEB-26, UI-WEB-28).

### UI-WEB-134 — In its `mr` and `full` modes the screenshot job script runs the version preflight first, and the mode `preflight` runs it alone
- **kind:** req
- **depends:** UI-WEB-49

In its `mr` and `full` modes the script runs the preflight of UI-WEB-49 first, before the fetch, `select`, the install and the Storybook build; the mode `preflight` runs it alone.
