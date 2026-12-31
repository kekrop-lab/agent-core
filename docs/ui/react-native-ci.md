### UI-RN-15 — A palette element has its stories in a file named after it, and a state story names the element and the state
- **kind:** req
- **depends:** UI-LNK-4, UI-PAL-22, UI-RN-76, UI-WEB-15, UI-WEB-18, UI-PAL-34

Stories are required for a palette element only, a base element or a block wherever its folder lies; a screen and a layout have none. The stories of a palette element sit in `<stem>.stories.tsx` beside the component file, in the component story format, by the same rules as UI-WEB-15; the linkage scan skips such a file (UI-LNK-4).
The story parameters `ds` and `state` mark a state story, and a component implementing an element must have one per state of the element's current spec, by the same rules as UI-WEB-18, so none for a state that the element drops (UI-PAL-22, UI-RN-76) or for one with `noVisual` (UI-PAL-34).
A state story writes `ds` and `state` as string literals in one parameters object with no brace between them.

### UI-RN-16 — A sample is a `*.sample.tsx` file that renders one element in one state, and the element carries its ID as `testID`
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-9, UI-RN-4, UI-RN-19, UI-STL-6

The `sample` pointer of a state (UI-PAL-6) names the file `design/samples/<state>.sample.tsx` of the element's folder (UI-STL-6), a `*.sample.tsx` file whose default export is a component without props that renders the element in exactly that state from the Designer's style objects. A sample imports `react-native`, style files and tokens, and no component of the Coder.
The root element of the element carries `testID="<ID>"` in a sample and in a component alike; this is the tag that the capture of UI-RN-19 finds.

### UI-RN-17 — The Storybook templates alias `react-native` to react-native-web and load the pseudo-locale and the determinism module
- **kind:** req
- **depends:** UI-PSL-1, UI-PSL-2, UI-RN-1, UI-WEB-89, UI-BRD-37

The layer ships `.claude/stack/ui-react-native/templates/storybook-main.ts` and `storybook-preview.ts`, which a consumer's Storybook imports. The main template resolves `react-native` to `react-native-web`; the preview template loads `.claude/stack/ui/tooling/ui-pseudo-locale.js` itself, without a copy, so a story is viewed in the pseudo-locale through its button. It also imports `.claude/stack/ui/tooling/ui-determinism.js`, the determinism module of UI-WEB-89, and the height reporter (UI-BRD-37), which styles nothing.
Nothing else styles a story, except that module under automation: the components bring the style objects of the Designer. The screenshots of the CI jobs are always taken with the pseudo-locale off.

### UI-RN-18 — A baseline is the approved react-native-web rendering of one state sample, stored as UI-SCB-1 says
- **kind:** req
- **depends:** UI-RN-3, UI-RN-16, UI-RN-19, UI-SCB-1

The baseline of a state of a base element or a block is `design/baselines/<state>.png` of its entity folder (UI-SCB-1), the PNG rendering by react-native-web of the `*.sample.tsx` file that the state names (UI-RN-16). Only the Designer's samples define a baseline, and a component is compared with it.
A screen and a layout have no ID, so the capture of UI-RN-19 finds none and this layer's screenshot job compares no baseline of theirs.

### UI-RN-67 — `ui-rn-screenshots.cjs` follows the baseline rules of the shared engine, and a baseline from a local machine is never valid
- **kind:** req
- **depends:** UI-RN-18, UI-SCB-2

`node .claude/stack/ui-react-native/tooling/ui-rn-screenshots.cjs` writes no baseline and its `compare` refuses an `--out` inside the `design/baselines` folder of any entity, exit 2, as UI-SCB-2 says. A pixel-exact image of one machine differs from another's in fonts and rendering, so only the baselines proposed by the CI image are valid.

### UI-RN-19 — The captured region is the first element tagged with the element ID, rendered deterministically and compared within a bounded tolerance
- **kind:** req
- **depends:** UI-RN-3, UI-RN-16, UI-WEB-27, UI-WEB-28

The image of a sample or of a story is the bounding box of the first element in document order whose `data-testid` (the form `testID` takes in react-native-web) is `<ID>` or `<ID>@<version>`, cropped from a page rendered at the `viewport` size; a page without it is `NO-ROOT`.
Rendering is made deterministic and two images are equal as UI-WEB-28 defines it, with the bounds taken from the keys `channelTolerance` and `pixelTolerance` of `.claude/ui-react-native.json` (UI-RN-3), with fonts from files of the repository; both at 0 compare exactly.

### UI-RN-20 — A run compares each sample with its baseline and each state story with the same baseline, and prints one finding per line
- **kind:** req
- **depends:** UI-RN-15, UI-RN-18, UI-RN-19, UI-WEB-29, UI-WEB-30, UI-WEB-53, UI-WEB-61, UI-WEB-99, UI-WEB-125, UI-WEB-126, UI-RN-21, UI-WEB-568, UI-WEB-570, UI-RN-77

`compare` takes the elements that `select` printed (UI-RN-21) and compares, for each state, the rendering of the sample and the image of each state story with the baseline, by the same rules as UI-WEB-29, the images being equal as UI-RN-19 says.
The findings are only `MISSING-BASELINE`, `STALE-BASELINE`, `MISMATCH`, `MISSING-STORY`, `NO-ROOT`, `MISSING-SAMPLE` (UI-WEB-99), `NO-VISUAL-STORY` (UI-WEB-568), `ZERO-SIZE-ROOT` (UI-WEB-570) and `STORY-FAILED` (UI-RN-77), named and ordered as in UI-WEB-30 (no `UNDECLARED-STATE` of UI-WEB-125: UI-WEB-126), the `STALE-BASELINE` line ending with ` max-delta=<D> pixels=<K>` as UI-WEB-30 says, and the non-failing `DEBT-MISMATCH` and `DEBT-MISSING-STORY` lines of UI-WEB-53 and UI-WEB-61, which the run without `--release` prints in place of a `MISMATCH` or a `MISSING-STORY` of a component declaring an older version of the element; a clean run prints `ui-rn-screenshots: OK (<N> images)` and exits 0, exit 2 being a usage error or a bad config.

### UI-RN-76 — The React Native screenshot check enumerates no state for a state an element drops, as UI-WEB-440 says for the web check
- **kind:** req
- **depends:** UI-PAL-11, UI-PAL-22, UI-PAL-24, UI-RN-15, UI-RN-20, UI-WEB-99, UI-WEB-440

`compare` of `ui-rn-screenshots.cjs` enumerates the resolved states of an element (UI-PAL-11), so a state that the element drops with `dropStates` (UI-PAL-22) has no sample, baseline or story in the run: the run prints no `MISSING-SAMPLE` (UI-WEB-99), `MISSING-BASELINE` or `MISSING-STORY` for it, and a component of the element needs no state story of it (UI-RN-15). A state that an element extending the dropping one declares again is an ordinary own state of that element.
The enumeration is the one of the web check, so the two checks list the same states of one palette element (UI-WEB-440).

### UI-RN-21 — A merge request run covers the elements of the affected components and the elements whose own files changed
- **kind:** req
- **depends:** UI-AFF-4, UI-AFF-18, UI-AFF-19, UI-RN-3, UI-RN-18, UI-SCB-3, UI-WEB-31, UI-WEB-39

The script's `select` command, given `--target <ref>` or `--full`, prints the elements of the run one ID per line in byte order, by the same rules as UI-WEB-31 with the files of UI-SCB-3 as its own files.
A changed `.claude/ui-react-native.json` selects elements as UI-WEB-39 says for the web configuration. A changed file in an entity's `design/` subfolder selects as UI-SCB-3 says.

### UI-RN-22 — A run with no element ends at once, before Storybook is built and before a browser starts
- **kind:** req
- **depends:** UI-AFF-4, UI-RN-21, UI-WEB-32

When the set of UI-RN-21 is empty, `select` prints the single line `ui-rn-screenshots: skipped (no affected element)` and exits 0, and the job ends green without building Storybook or starting a browser, as UI-WEB-32 says.

### UI-RN-23 — The job refuses a configuration under which a change would be screenshotted too little
- **kind:** req
- **depends:** UI-AFF-8, UI-AFF-13, UI-AFF-15, UI-RN-3, UI-WEB-36

`select` exits 2 with one message naming the key when `.claude/ui-affected.json` does not cover the `tokens` directory of this layer's config by an entry of its `tokens` key, or the `style` directory by an entry of its `roots` key, by the same rules as UI-WEB-36.

### UI-RN-24 — The Storybook configuration directory is declared as the global base by the consumer
- **kind:** info
- **depends:** UI-AFF-12, UI-AFF-28, UI-WEB-37

A consumer lists the Storybook configuration directory `.storybook/` and the style files every element renders on under `globalBase` of `.claude/ui-affected.json`, as UI-WEB-37 says for the web layer; a changed story file seeds the components it imports, and yields a full run only when it reaches none (UI-AFF-28).

### UI-RN-25 — The job `ui-react-native-screenshots` runs on merge request pipelines that change one of its inputs and on default-branch pushes, and is blocking
- **kind:** req
- **depends:** UI-RN-20, UI-RN-22, UI-RN-27, UI-RN-48, UI-WEB-33, UI-RN-55

`.claude/stack/ui-react-native/ci/ui-rn-screenshots.yml` defines `ui-react-native-screenshots` with a `rules:` entry for merge-request-event pipelines, filtered as UI-RN-55 says, and one for a push to the default branch, in the `verify` stage and `interruptible`. It runs `select` with the target branch, and, in the mode `push` on a default-branch push, `select --full`, and ends there when the set is empty; otherwise it installs the consumer's dependencies (UI-RN-48), then builds Storybook with the command of the variable `UI_RN_STORYBOOK_BUILD` (default `npx storybook build -o storybook-static`) and runs `compare`.
It publishes the `--out` directory as a job artifact whether the job passes or fails. It is the only screenshot job that runs on a merge request.

### UI-RN-26 — The job `ui-react-native-screenshots-release` runs the full react-native-web set on the release checkpoint pipelines
- **kind:** req
- **depends:** UI-RN-20, UI-RN-25, UI-WEB-34, UI-WEB-53, UI-WEB-61

The same fragment defines `ui-react-native-screenshots-release`, running `select --full` and `compare --release` on the pipelines and with the artifact of UI-WEB-34, and never on a merge request or a task branch. The release checkpoint always has the full set rendered by react-native-web.
With `--release` a mismatch or a missing story of a component declaring an older version of the element is a failing `MISMATCH` or `MISSING-STORY`, never a `DEBT-MISMATCH` (UI-WEB-53) or a `DEBT-MISSING-STORY` (UI-WEB-61).
A finding of this run is a defect of the release and is handled by the existing mechanism for a red release run.

### UI-RN-27 — The screenshot jobs run in one image, chosen by a variable whose default is the layer image of the recorded Playwright version
- **kind:** req
- **depends:** UI-RN-35, UI-WEB-35, TOOL-IMG-4, TOOL-IMG-6

The image comes from the variable `UI_RN_IMAGE`, which a consumer sets in the project hook of the job; its default is the image `agent-core-ui-react-native` (TOOL-IMG-4, TOOL-IMG-6), whose Playwright is the version recorded in UI-RN-35, with an exact tag and no `latest`. Both screenshot jobs use the same value, and a change of it makes baselines stale, as UI-WEB-35 says.

### UI-RN-52 — Before any work, a screenshot job compares the Playwright version of its image with the pinned one
- **kind:** req
- **depends:** UI-RN-27, UI-RN-35, UI-WEB-49

`ui-react-native-screenshots` and `ui-react-native-screenshots-release` run the preflight of UI-WEB-49 with the names of this layer. In the modes `mr`, `push` and `full` of `.claude/stack/ui-react-native/tooling/ui-rn-screenshots-job.sh` it runs first, before the fetch, `select`, the install and the Storybook build; the mode `preflight` runs it alone.
The version of the job is the exact Playwright version of the README table (UI-RN-35), which the script holds as a constant. The image reference is the value of the variable `CI_JOB_IMAGE`, or of `UI_RN_IMAGE` (UI-RN-27) when `CI_JOB_IMAGE` is not set; its tag is read by the rule of UI-WEB-49 and installs nothing.

### UI-RN-53 — A version mismatch or an unreadable image tag fails the React Native job at once with one line, exit 2
- **kind:** req
- **depends:** UI-RN-52, UI-WEB-50

The lines and the exit code are those of UI-WEB-50 with the prefix `ui-rn-screenshots:` in place of `ui-web-screenshots:`, and with nothing fetched, installed or built:
`ui-rn-screenshots: Playwright image version <image-version> does not match playwright package version <package-version>; <variable> chose the image <image-reference>`
`ui-rn-screenshots: no Playwright version can be read from the tag of the image <image-reference> chosen by <variable>; use a tag of the form v<X.Y.Z> or v<X.Y.Z>-<suffix>`
The `<variable>` is `CI_JOB_IMAGE` or `UI_RN_IMAGE`, whichever UI-RN-52 read the reference from. Equal versions let the job go on and print nothing.

### UI-RN-54 — The tag parsing is one copy in `stack/ui`, which the web and the React Native scripts both call
- **kind:** req
- **depends:** UI-RN-52, UI-WEB-49, UI-WEB-124

The reading of the tag and the comparison of UI-WEB-49 are one shell file of the shared layer, `.claude/stack/ui/tooling/ui-playwright-preflight.sh`, which takes the message prefix, the version of the job and the names of the image variables in the order they are tried. `ui-web-screenshots-job.sh` calls it with its job label (`ui-web-screenshots`, or `ui-web-board` for the board job, UI-WEB-124), its version, `CI_JOB_IMAGE` and `UI_WEB_IMAGE`; `ui-rn-screenshots-job.sh` calls it with `ui-rn-screenshots`, its version, `CI_JOB_IMAGE` and `UI_RN_IMAGE`. `stack/ui-react-native` requires `stack/ui` and not `stack/ui-web`, so the shared layer is the one place both can read it from. No script holds a second copy of the parsing.

### UI-RN-28 — The tokens and lint jobs run on every pipeline that holds them, are blocking, and run on the layer image that carries the recorded tool versions
- **kind:** req
- **depends:** UI-RN-9, UI-RN-10, UI-RN-35, VEN-SEAM-9, VEN-SEAM-10, UI-RN-55, UI-RN-27, TOOL-IMG-4, UI-WEB-142

The fragments `ui-rn-tokens.yml` (job `ui-react-native-tokens`, running `check` of UI-RN-9) and `ui-rn-lint.yml` (job `ui-react-native-lint`, running ESLint with the config of UI-RN-10) lie under `.claude/stack/ui-react-native/ci/`. Each job extends the hook `.<job>-project` (`.ui-react-native-tokens-project` for the first), runs on the image of `UI_RN_IMAGE` (UI-RN-27, TOOL-IMG-4), which carries the tools of UI-RN-35 other than Storybook and react-native-web at their exact versions, so the job installs no tool, and carries the exclusion rule of UI-WEB-142 first and then a `rules:` filter on the merge-request-event pipeline only, as UI-RN-55 says.
Every job of the layer, the screenshot jobs included, follows the fragment rules of VEN-SEAM-9 and VEN-SEAM-10.

### UI-RN-55 — The four heavy jobs of the layer run on a merge request pipeline only when the merge request changes one of their inputs
- **kind:** req
- **depends:** CI-FP-1, CI-FP-2, CI-FP-3, CI-FP-4, CI-FP-6, UI-RN-65

`ui-react-native-a11y`, `ui-react-native-tokens`, `ui-react-native-lint` and `ui-react-native-screenshots` each declare an input list in their fragment under `.claude/stack/ui-react-native/ci/`, as CI-FP-1 and CI-FP-2 say, and a merge request that changes none of its paths gets a pipeline without the job. The layout-dependent part is set as CI-FP-4 says, in the variables `UI_RN_STYLE_INPUT`, `UI_RN_TOKENS_INPUT`, `UI_RN_DESIGN_INPUT`, `UI_RN_SOURCE_INPUT` and `UI_RN_COMPONENTS_INPUT`, with the defaults of UI-RN-65, set in the `.<job>-project` hook of the job that reads them.
Each of the four also runs with no filter on a push to the default branch (CI-FP-3), `ui-react-native-a11y` and `ui-react-native-screenshots` included: they run in the mode `push` (full selection, no `--release`), so the debt lines are tolerated as on a merge request. Tokens and lint run unfiltered on every other pipeline too. The release jobs carry no filter, and none of the four is a barrier job (CI-FP-6).

### UI-RN-60 — The input list of `ui-react-native-lint` includes the folders of the screen and layout entities and the `design/` subfolders of all entities
- **kind:** req
- **depends:** UI-RN-55, UI-RN-56, UI-RN-58, UI-RN-59, UI-RN-65, CI-FP-4

The job `ui-react-native-lint` also runs the rules `ui-rn/screen-markup` and `ui-rn/screen-style-props` (UI-RN-58, UI-RN-59), so its input list (UI-RN-55) holds the screen components (UI-RN-56) and the stylesheets of the blocks, screens and layouts. Each is a layout-dependent part set in a variable of the `.ui-react-native-lint-project` hook by the convention of UI-RN-55 and CI-FP-4, with the defaults of UI-RN-65: `UI_RN_SCREENS_INPUT` for the screen and layout folders and `UI_RN_DESIGN_INPUT` for the `design/` subfolders, so a merge request that changes only a screen component or a block, screen or layout stylesheet gets the job.

### UI-RN-65 — The default of each input variable names the per-entity paths
- **kind:** req
- **depends:** UI-STL-4, UI-STP-10, CI-FP-4

`UI_RN_STYLE_INPUT` is `design/style/**/*` and `UI_RN_TOKENS_INPUT` is `design/tokens/**/*`; `UI_RN_DESIGN_INPUT` is `src/**/design/**/*`, the `design/` subfolder of every entity with its passport, stylesheet, samples and baselines; `UI_RN_SCREENS_INPUT` is `src/{features/*/screens,app/layouts}/**/*`; `UI_RN_COMPONENTS_INPUT` is `src/**/*.styles*.ts`; `UI_RN_FORMAT_INPUT` is `src/**/*`; `UI_RN_SOURCE_INPUT` is every file of the kinds that the Storybook build reads, from the repository root.
The jobs read them as follows: tokens `UI_RN_TOKENS_INPUT` and `UI_RN_STYLE_INPUT`; lint `UI_RN_STYLE_INPUT`, `UI_RN_COMPONENTS_INPUT`, `UI_RN_SCREENS_INPUT` and `UI_RN_DESIGN_INPUT`; screenshots and accessibility `UI_RN_STYLE_INPUT`, `UI_RN_TOKENS_INPUT`, `UI_RN_DESIGN_INPUT` and `UI_RN_SOURCE_INPUT`; format `UI_RN_STYLE_INPUT` and `UI_RN_FORMAT_INPUT`.
No variable names a baselines directory, a palette directory or a screen stylesheet directory: those are inside `UI_RN_DESIGN_INPUT`.

### UI-RN-34 — `--renderer <module>` replaces the browser for the layer's own tests, and nothing else can
- **kind:** req
- **depends:** UI-RN-20, UI-RN-25, UI-RN-26, UI-WEB-41

`compare --renderer <module>` loads the named module in place of the real browser; it exists for the tests only, as UI-WEB-41 says for the renderer.
No environment variable selects it, and the jobs of the layer never pass it: a CI run always renders with the real browser.

### UI-RN-35 — The tool versions are exact, current stable, and recorded in one table of the layer's README
- **kind:** req
- **depends:** UI-WEB-22, UI-RNA-20, UI-FMT-3

The README table lists Node, ESLint, the TypeScript parser, Prettier (UI-FMT-3), Storybook, react-native-web, Playwright, `@axe-core/playwright`, axe-core (UI-RNA-20), pnpm, Yarn and the tag of the layer image, each with one exact version, never a range or `latest`. The table is the only place a version is stated: the CI fragments and the Dockerfile of the layer image read or repeat it from there, as UI-WEB-22 says.
The Storybook and react-native-web rows are the versions the layer's templates were tested with; no CI job installs them, because they are the consumer's dependencies.
Playwright and its browser build are paired: the layer image carries the browser build of the recorded Playwright version.

### UI-RN-36 — The Designer follows Apple's Human Interface Guidelines on iOS and Material Design on Android
- **kind:** info
- **depends:** UI-RN-5

Where the two platforms differ in the look or behaviour of an element, the Designer states the difference in the element's spec and keeps it in the style layer through the platform variants of UI-RN-5. A platform convention is followed on its platform and is not copied to the other.
That a design follows these guidelines is a review judgement and not a check.

### UI-RN-37 — An interactive element has a touch target of at least 44 points on iOS and 48 dp on Android
- **kind:** info
- **depends:** UI-RN-36, UI-A11Y-2, UI-RNA-30

The target is the area that reacts to a touch, which may exceed the drawn element by padding or a hit slop. A single value of 48 satisfies both platforms; the size is a token, never a literal in a style file.
The size is a rule of the accessibility bar (UI-A11Y-2, UI-RNA-30), so a miss is a defect and not a matter of taste. That the sizes are met is a review judgement and not a check.

### UI-RN-38 — A screen respects the safe areas, which the Coder applies at run time
- **kind:** info
- **depends:** UI-RN-4, UI-RN-36

The element spec of a screen says which edges stay inside the safe area (notch, status bar, home indicator, navigation bar). The inset values exist only at run time, so the style files hold none and the component applies the insets as padding to the edges the spec names.
That text and controls stay clear of the unsafe areas is a review judgement and not a check.

### UI-RN-39 — An element is designed for the largest font scale of the operating system, the native counterpart of the pseudo-locale
- **kind:** info
- **depends:** UI-PSL-1, UI-RN-36, UI-A11Y-2, UI-RNA-30

The Designer checks each text-bearing element at the default and at the largest font scale the operating system offers (Dynamic Type on iOS, font size on Android), so text growth wraps, scrolls or truncates by design and never clips or overlaps. A component does not switch font scaling off.
The pseudo-locale of UI-PSL-1 covers the growth of translated text in the react-native-web views; font scaling covers the native platform, where it is a review judgement and not a check. It is also a rule of the accessibility bar (UI-A11Y-2, UI-RNA-30), so a miss is a defect.

### UI-RN-40 — The i18n checks of a React Native project are those of `stack/ui`, run on i18next JSON locales in the `namespaced` layout
- **kind:** info
- **depends:** UI-LOC-1, UI-LOC-8, UI-LOC-12, UI-LOC-14, UI-LOC-16, UI-LOC-17

The layer adds no locale check, no locale file format and no CI job for locales: missing and unused keys and locale parity are checked by `ui-locale.cjs` and its job `ui-locale-check`, which `stack/ui` ships and this layer receives with it.
The consumer sets `layout` to `namespaced` (UI-LOC-14) for i18next's `<locale>/<namespace>.json` files, writes the namespace in the key, `t('common:save')` (UI-LOC-16), and uses i18next's `_one` and `_other` plural suffixes (UI-LOC-8); a namespace missing in one locale is a parity finding (UI-LOC-17).

### UI-RN-47 — The real react-native-web renderer is tested on a synthetic page, and the Storybook and react-native-web build is not tested in this repository
- **kind:** info
- **depends:** UI-RN-17, UI-RN-19, UI-RN-34

The tests of the layer run the real renderer, with its real browser, on a synthetic static page that stands for a built Storybook (its index, a sample, a state story, an error page); the Storybook build with the `react-native` alias and the preview template are not built here, because no consumer app exists in this repository.
So the first real run of that build is the consumer's, and a defect found there is a defect of the template or the renderer to be fixed in the layer.

### UI-RN-48 — The screenshot jobs install the consumer's dependencies by the lockfile, and refuse two lockfiles or none
- **kind:** req
- **depends:** UI-RN-22, UI-RN-25, UI-RN-26, UI-RN-35, UI-WEB-42

After `select` found a non-empty set (UI-RN-22), both screenshot jobs install the consumer's dependencies (the Storybook framework builder, React Native) from the one lockfile in the application root (the repository root when `appRoot` is not set), with the frozen flag, by the rule of UI-WEB-42, and install nothing else: Playwright is in the image, and Storybook and react-native-web are the consumer's own dependencies. The lockfile decides the command:
- `package-lock.json` runs `npm ci --no-audit --no-fund`;
- `pnpm-lock.yaml` runs `pnpm install --frozen-lockfile`;
- `yarn.lock` runs `yarn install --frozen-lockfile`.
More than one of the three files, or none of them, is a refusal with exit 2: the message names the lockfiles found, or the three that were looked for, and the job never falls back to an unlocked install. A `package.json` without a lockfile is the "none" case.

### UI-RN-49 — `UI_RN_INSTALL` replaces the whole install command, and the image carries pnpm and Yarn at the recorded version
- **kind:** req
- **depends:** UI-RN-35, UI-RN-48, UI-WEB-43

The variable `UI_RN_INSTALL`, when set and not empty, is the whole install command of UI-RN-48, as `UI_RN_STORYBOOK_BUILD` is the whole build command: no lockfile is looked for, so neither refusal of UI-RN-48 applies, and the job installs no package manager for it. A consumer sets it in the project hook of the job, and it is independent of `UI_WEB_INSTALL`.
When the lockfile chose `pnpm` or `yarn`, the job runs that tool and installs no package manager: the image carries it at the exact version of the README table (UI-RN-35), never `latest`; the recorded Yarn is a 1.x release, the one whose flag is `--frozen-lockfile`. `npm` is the one shipped with the image's Node and has no row in the table.

### UI-RN-50 — Playwright comes from the image, Storybook and react-native-web are the consumer's own dependencies, and a missing one fails the job before the build
- **kind:** req
- **depends:** UI-RN-35, UI-RN-48, UI-RN-49, UI-WEB-44, TOOL-IMG-4

The image of `UI_RN_IMAGE` carries `playwright@<version>` of UI-RN-35 (TOOL-IMG-4) and neither Storybook nor react-native-web. After the dependency install of UI-RN-48 the job runs no `npm install`, `pnpm add` or `yarn add`, with or without `UI_RN_INSTALL` (UI-RN-49), by the rule of UI-WEB-44; their versions are the ones the consumer's lockfile gives, and the layer pins none for CI.
When the dependency tree has no `storybook` or no `react-native-web` package, the job stops before the Storybook build with exit 2 and one line on standard error that names the missing package and says to add it to the project's dependencies.

### UI-RN-79 — With `storybookSourceMaps` false in `.claude/ui-react-native.json` the React Native board jobs store no source maps
- **kind:** req
- **depends:** UI-BRD-17, UI-BRD-18, UI-BRD-72, UI-RN-3, UI-WEB-697, UI-WEB-698, UI-WEB-699

`storybookSourceMaps` is a boolean key of `.claude/ui-react-native.json`, default `true`: the maps stay.
With `false`, `ui-react-native-board` and `ui-react-native-board-release` leave the maps of UI-WEB-698, and their reference comments, out of `storybook/` in the `ui-board/` they store, and print the line of UI-WEB-697. No other React Native job stores a Storybook build.
Each file's key acts on its own layer's jobs alone: that of `.claude/ui-web.json` (UI-WEB-697) does nothing here.

### UI-RN-72 — `ui-rn-screenshots.cjs` renders through the shared engine with up to `UI_RENDER_WORKERS` pages of one browser, each story in a context of its own
- **kind:** req
- **depends:** UI-RN-16, UI-RN-17, UI-RN-34, UI-RN-47, UI-RN-67, UI-WEB-132, UI-LAY-8, UI-LAY-9

The `compare` of `ui-rn-screenshots.cjs` is the shared engine of UI-WEB-132, so the worker count of UI-LAY-8 applies to it exactly as UI-WEB-132 states: up to `UI_RENDER_WORKERS` calls to the renderer in flight, the findings, the files and the exit code those of the serial run, and with the value 1 the serial run. A bad value is exit 2 naming the variable (UI-LAY-8).
The renderer of this layer, `ui-rn-renderer.cjs`, finds the story of a sample by the story name rule (the sample's repository path as the name, UI-RN-17) and shoots the root marked by the `testID` of the element (UI-RN-16); with the count above 1 it serves several samples at once, each on a page of its own, and a sample with no story in the build is the same exit 2 as in the serial run (UI-LAY-9).
The layer's own tests replace the browser with `--renderer` (UI-RN-34) and prove the count with a renderer that completes out of order; the real react-native-web build stays untested in this repository (UI-RN-47).

### UI-RNA-55 — `ui-rn-a11y.cjs scan` is the shared run of UI-WA-53, so `UI_RENDER_WORKERS` applies to its stories and to each state of its screens
- **kind:** req
- **depends:** UI-RNA-32, UI-RNA-35, UI-WA-27, UI-WA-53, UI-LAY-8, UI-LAY-9, UI-WA-102

`scan` of `ui-rn-a11y.cjs` runs the core of UI-WA-53, so up to `UI_RENDER_WORKERS` pages of one browser (UI-LAY-8) check the stories of the selected elements and the states of the listed screens, with the findings, the files and the exit code of the serial run, and with the value 1 the serial run. After a context that did not close (UI-WA-102) the next screen gets a new browser, as UI-WA-53 says. A bad value is exit 2 naming the variable (UI-LAY-8).
Each state of a screen is opened under `UI_RN_APP_URL` in a fresh browser context of its own, closed after the state is scanned (UI-RNA-32, UI-WA-27), whatever the count, and a finding of a named state carries `<screen-id>/<state-name>` (UI-RNA-35). The variable is set in the project hook of each accessibility job beside `UI_RN_APP_START`, `UI_RN_APP_URL` and `UI_RN_APP_TIMEOUT`, and it is the same variable the web layer reads (UI-LAY-8).

### UI-WEB-618 — A layer with no screen pictures takes nothing from the screens of the verdict
- **kind:** req
- **depends:** UI-AFF-34, UI-AFF-36, UI-AFF-37, UI-RN-21, UI-RN-22

The React Native `select` adds no element and prints no line for the `screens` of the verdict (UI-AFF-37): its gate renders the stories of elements and the listed application screens, and no story of a screen. A verdict with screens alone is, for UI-RN-21, one with no component, and UI-RN-22 applies.
Nothing the layer renders is lost: a stories file that stands for an element seeds that element's components. Where an element it names has no component of its own, and where its parameters cannot be read and it gives no component, the helper is a full run (UI-AFF-34, UI-AFF-36).
