### UI-RN-15 — A palette element has its stories in a file named after it, and a state story names the element and the state
- **kind:** req
- **depends:** UI-LNK-4, UI-RN-43, UI-WEB-15, UI-WEB-18

Stories are required for a palette element only; a feature component has none. The stories of a palette element sit in `<stem>.stories.tsx` beside the component file, in the component story format, by the same rules as UI-WEB-15; the linkage scan skips such a file (UI-LNK-4).
The story parameters `ds` and `state` mark a state story, and a component implementing an element must have one per state of the element's current spec, by the same rules as UI-WEB-18.
A state story writes `ds` and `state` as string literals in one parameters object with no brace between them, so that both screenshot legs recognise it (UI-RN-43).

### UI-RN-16 — A sample is a `*.sample.tsx` file that renders one element in one state, and the element carries its ID as `testID`
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-9, UI-RN-4, UI-RN-19

The `sample` pointer of a state (UI-PAL-6) names a `*.sample.tsx` file whose default export is a component without props that renders the element in exactly that state from the Designer's style objects. A sample imports `react-native`, style files and tokens, and no component of the Coder.
The root element of the element carries `testID="<ID>"` in a sample and in a component alike; this is the tag that the capture of UI-RN-19 finds.

### UI-RN-17 — The Storybook templates alias `react-native` to react-native-web and load the pseudo-locale and the determinism module
- **kind:** req
- **depends:** UI-PSL-1, UI-PSL-2, UI-RN-1, UI-WEB-89

The layer ships `.claude/stack/ui-react-native/templates/storybook-main.ts` and `storybook-preview.ts`, which a consumer's Storybook imports. The main template resolves `react-native` to `react-native-web`; the preview template loads `.claude/stack/ui/tooling/ui-pseudo-locale.js` itself, without a copy, so a story is viewed in the pseudo-locale through its button. It also imports `.claude/stack/ui/tooling/ui-determinism.js`, the determinism module of UI-WEB-89.
Nothing else styles a story, except that module under automation: the components bring the style objects of the Designer. The screenshots of the CI jobs are always taken with the pseudo-locale off.

### UI-RN-18 — A baseline is the approved react-native-web rendering of one state sample, stored as `<ID>/<state>.png`
- **kind:** req
- **depends:** UI-RN-3, UI-RN-16, UI-RN-41, UI-WEB-25, UI-WEB-26

The baselines lie in the `baselines` directory in the layout and under the ownership of UI-WEB-25: only the Designer's samples define a baseline, and a component is compared with it.
`node .claude/stack/ui-react-native/tooling/ui-rn-screenshots.cjs` has no option that writes into the `baselines` directory, and its `compare` command refuses an `--out` inside it (exit 2); it writes the proposed baselines, the story images and the difference images to `--out`, as UI-WEB-26 says. The subdirectory `emulator` of the `baselines` directory is not part of this set: it holds the emulator baselines of UI-RN-41. A baseline from a local machine is never valid.

### UI-RN-19 — The captured region is the first element tagged with the element ID, rendered deterministically and compared within a bounded tolerance
- **kind:** req
- **depends:** UI-RN-3, UI-RN-16, UI-WEB-27, UI-WEB-28

The image of a sample or of a story is the bounding box of the first element in document order whose `data-testid` (the form `testID` takes in react-native-web) is `<ID>` or `<ID>@<version>`, cropped from a page rendered at the `viewport` size; a page without it is `NO-ROOT`.
Rendering is made deterministic and two images are equal as UI-WEB-28 defines it, with the bounds taken from the keys `channelTolerance` and `pixelTolerance` of `.claude/ui-react-native.json` (UI-RN-3), with fonts from files of the repository; both at 0 compare exactly. The `tolerance` key of the emulator leg is not one of them.

### UI-RN-20 — A run compares each sample with its baseline and each state story with the same baseline, and prints one finding per line
- **kind:** req
- **depends:** UI-RN-15, UI-RN-18, UI-RN-19, UI-WEB-29, UI-WEB-30, UI-WEB-53, UI-WEB-61, UI-RN-21

`compare` takes the elements that `select` printed (UI-RN-21) and compares, for each state, the rendering of the sample and the image of each state story with the baseline, by the same rules as UI-WEB-29, the images being equal as UI-RN-19 says.
The findings and their order are those of UI-WEB-30 with the same names (`MISSING-BASELINE`, `STALE-BASELINE`, `MISMATCH`, `MISSING-STORY`, `NO-ROOT`), the `STALE-BASELINE` line ending with ` max-delta=<D> pixels=<K>` as UI-WEB-30 says, and the non-failing `DEBT-MISMATCH` and `DEBT-MISSING-STORY` lines of UI-WEB-53 and UI-WEB-61, which the run without `--release` prints in place of a `MISMATCH` or a `MISSING-STORY` of a component declaring an older version of the element; a clean run prints `ui-rn-screenshots: OK (<N> images)` and exits 0, exit 2 being a usage error or a bad config.

### UI-RN-21 — A merge request run covers the elements of the affected components and the elements whose own files changed
- **kind:** req
- **depends:** UI-AFF-4, UI-AFF-18, UI-AFF-19, UI-RN-3, UI-RN-18, UI-WEB-31, UI-WEB-39, UI-RN-41

The script's `select` command, given `--target <ref>` or `--full`, prints the elements of the run one ID per line in byte order, by the same rules as UI-WEB-31 with the element's `*.styles.ts` and `*.sample.tsx` files as its own files.
A changed `.claude/ui-react-native.json` and a changed baseline file select elements as UI-WEB-39 says for the web configuration and baselines; a file under `<baselines>/emulator/` selects nothing, because the emulator runs the full set only (UI-RN-41).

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
- **depends:** UI-AFF-12, UI-AFF-15, UI-WEB-37

A consumer lists the Storybook configuration directory `.storybook/` and the style files every element renders on under `globalBase` of `.claude/ui-affected.json`, as UI-WEB-37 says for the web layer; a changed story file also yields a full run (UI-AFF-15).

### UI-RN-25 — The job `ui-react-native-screenshots` runs on merge request pipelines that change one of its inputs and on default-branch pushes, and is blocking
- **kind:** req
- **depends:** UI-RN-20, UI-RN-22, UI-RN-27, UI-RN-48, UI-WEB-33, UI-RN-55

`.claude/stack/ui-react-native/ci/ui-rn-screenshots.yml` defines `ui-react-native-screenshots` with a `rules:` entry for merge-request-event pipelines, filtered as UI-RN-55 says, and one for a push to the default branch, in the `verify` stage and `interruptible`. It runs `select` with the target branch, and, in the mode `push` on a default-branch push, `select --full`, and ends there when the set is empty; otherwise it installs the consumer's dependencies (UI-RN-48), then builds Storybook with the command of the variable `UI_RN_STORYBOOK_BUILD` (default `npx storybook build -o storybook-static`) and runs `compare`.
It publishes the `--out` directory as a job artifact whether the job passes or fails. It is the only screenshot job that runs on a merge request, and no emulator is involved.

### UI-RN-26 — The job `ui-react-native-screenshots-release` runs the full react-native-web set on the release checkpoint pipelines, whether or not the emulator ran
- **kind:** req
- **depends:** UI-RN-20, UI-RN-25, UI-RN-30, UI-WEB-34, UI-WEB-53, UI-WEB-61

The same fragment defines `ui-react-native-screenshots-release`, running `select --full` and `compare --release` on the pipelines and with the artifact of UI-WEB-34, and never on a merge request or a task branch. Its run does not depend on the emulator job (UI-RN-30), so the release checkpoint always has the full set rendered by react-native-web.
With `--release` a mismatch or a missing story of a component declaring an older version of the element is a failing `MISMATCH` or `MISSING-STORY`, never a `DEBT-MISMATCH` (UI-WEB-53) or a `DEBT-MISSING-STORY` (UI-WEB-61); the emulator leg is unchanged and strict.
A finding of this run is a defect of the release and is handled by the existing mechanism for a red release run.

### UI-RN-27 — The screenshot jobs run in one image, chosen by a variable whose default is the Playwright image of the recorded version
- **kind:** req
- **depends:** UI-RN-35, UI-WEB-35

The image comes from the variable `UI_RN_IMAGE`, which a consumer sets in the project hook of the job; its default is the official Playwright image for the version recorded in UI-RN-35, with an exact tag and no `latest`. Both screenshot jobs use the same value, and a change of it makes baselines stale, as UI-WEB-35 says.

### UI-RN-52 — Before any work, a screenshot job compares the Playwright version of its image with the one it installs
- **kind:** req
- **depends:** UI-RN-27, UI-RN-35, UI-RN-50, UI-WEB-49

`ui-react-native-screenshots` and `ui-react-native-screenshots-release` run the preflight of UI-WEB-49 with the names of this layer. In the modes `mr`, `push` and `full` of `.claude/stack/ui-react-native/tooling/ui-rn-screenshots-job.sh` it runs first, before the fetch, `select`, the install and the Storybook build; the mode `preflight` runs it alone.
The version of the job is the exact Playwright version the script installs (UI-RN-50), the one of the README table (UI-RN-35). The image reference is the value of the variable `CI_JOB_IMAGE`, or of `UI_RN_IMAGE` (UI-RN-27) when `CI_JOB_IMAGE` is not set; its tag is read by the rule of UI-WEB-49 and installs nothing.

### UI-RN-53 — A version mismatch or an unreadable image tag fails the React Native job at once with one line, exit 2
- **kind:** req
- **depends:** UI-RN-52, UI-WEB-50

The lines and the exit code are those of UI-WEB-50 with the prefix `ui-rn-screenshots:` in place of `ui-web-screenshots:`, and with nothing fetched, installed or built:
`ui-rn-screenshots: Playwright image version <image-version> does not match playwright package version <package-version>; <variable> chose the image <image-reference>`
`ui-rn-screenshots: no Playwright version can be read from the tag of the image <image-reference> chosen by <variable>; use a tag of the form v<X.Y.Z> or v<X.Y.Z>-<suffix>`
The `<variable>` is `CI_JOB_IMAGE` or `UI_RN_IMAGE`, whichever UI-RN-52 read the reference from. Equal versions let the job go on and print nothing.

### UI-RN-54 — The tag parsing is one copy in `stack/ui`, which the web and the React Native scripts both call
- **kind:** req
- **depends:** UI-RN-52, UI-WEB-49

The reading of the tag and the comparison of UI-WEB-49 are one shell file of the shared layer, `.claude/stack/ui/tooling/ui-playwright-preflight.sh`, which takes the message prefix, the version of the job and the names of the image variables in the order they are tried. `ui-web-screenshots-job.sh` calls it with `ui-web-screenshots`, its version, `CI_JOB_IMAGE` and `UI_WEB_IMAGE`; `ui-rn-screenshots-job.sh` calls it with `ui-rn-screenshots`, its version, `CI_JOB_IMAGE` and `UI_RN_IMAGE`. `stack/ui-react-native` requires `stack/ui` and not `stack/ui-web`, so the shared layer is the one place both can read it from. No script holds a second copy of the parsing.

### UI-RN-28 — The tokens and lint jobs run on every pipeline that holds them, are blocking, and install the recorded tool versions themselves
- **kind:** req
- **depends:** UI-RN-9, UI-RN-10, UI-RN-35, VEN-SEAM-9, VEN-SEAM-10, UI-RN-55

The fragments `ui-rn-tokens.yml` (job `ui-react-native-tokens`, running `check` of UI-RN-9) and `ui-rn-lint.yml` (job `ui-react-native-lint`, running ESLint with the config of UI-RN-10) lie under `.claude/stack/ui-react-native/ci/`. Each job extends the hook `.<job>-project` (`.ui-react-native-tokens-project` for the first), installs the exact versions of UI-RN-35 into its own workspace, and carries a `rules:` filter on the merge-request-event pipeline only, as UI-RN-55 says.
Every job of the layer, the screenshot and emulator jobs included, follows the fragment rules of VEN-SEAM-9 and VEN-SEAM-10.

### UI-RN-55 — The four heavy jobs of the layer run on a merge request pipeline only when the merge request changes one of their inputs
- **kind:** req
- **depends:** CI-FP-1, CI-FP-2, CI-FP-3, CI-FP-4, CI-FP-6

`ui-react-native-a11y`, `ui-react-native-tokens`, `ui-react-native-lint` and `ui-react-native-screenshots` each declare an input list in their fragment under `.claude/stack/ui-react-native/ci/`, as CI-FP-1 and CI-FP-2 say, and a merge request that changes none of its paths gets a pipeline without the job. The layout-dependent part is set as CI-FP-4 says, in the variables `UI_RN_STYLE_INPUT`, `UI_RN_TOKENS_INPUT`, `UI_RN_BASELINES_INPUT`, `UI_RN_PALETTE_INPUT`, `UI_RN_SOURCE_INPUT` and `UI_RN_COMPONENTS_INPUT`, set in the `.<job>-project` hook of the job that reads them.
Each of the four also runs with no filter on a push to the default branch (CI-FP-3), `ui-react-native-a11y` and `ui-react-native-screenshots` included: they run in the mode `push` (full selection, no `--release`), so the debt lines are tolerated as on a merge request. Tokens and lint run unfiltered on every other pipeline too. The release jobs carry no filter, and none of the four is a barrier job (CI-FP-6).

### UI-RN-29 — The job `ui-react-native-emulator-release` runs on the release checkpoint pipelines only
- **kind:** req
- **depends:** UI-RN-28, UI-WEB-34

`.claude/stack/ui-react-native/ci/ui-rn-emulator.yml` defines `ui-react-native-emulator-release` with the `rules:` of `ui-react-native-screenshots-release` (UI-WEB-34): a push to the release branch and the release tag, never a merge request or a task branch.
It runs in the image of the variable `UI_RN_EMULATOR_IMAGE` (an immutable reference, a digest or a dated tag, never a floating tag or `latest`), which carries the Android SDK, and publishes its `--out` directory as a job artifact whether it passes or fails.

### UI-RN-30 — The emulator job runs only when `/dev/kvm` is usable, and otherwise ends green with a one-line reason
- **kind:** req
- **depends:** UI-RN-29, UI-RN-34, UI-RN-26, UI-RN-31

The job's first step checks that the device `/dev/kvm` exists and can be opened for reading and writing. When it cannot, the job prints one line, `ui-rn-emulator: skipped (/dev/kvm is missing)` or `ui-rn-emulator: skipped (/dev/kvm is not readable and writable)`, and exits 0 before it downloads or starts anything.
A skipped job is not a failure and hides no finding: the release checkpoint's full screenshot set is the run of UI-RN-26. A consumer whose runner has the device gets the emulator leg of UI-RN-31 with no other setting.

### UI-RN-31 — The emulator is started for the job, stopped after it, and never runs without hardware acceleration
- **kind:** req
- **depends:** UI-RN-30, UI-RN-32

The job starts an Android emulator with hardware acceleration required, runs its leg (UI-RN-32), and stops the emulator in every exit path, failure and cancellation included, so no emulator or its memory outlives the job.
The job has no unaccelerated mode: with the device usable, an emulator that does not start accelerated fails the job with its message, and an unusable device is the skip of UI-RN-30.

### UI-RN-32 — The emulator leg runs the end-to-end flows and compares a capture of every state with its emulator baseline within the tolerance
- **kind:** req
- **depends:** UI-RN-3, UI-RN-31, UI-RN-33, UI-RN-41

The leg runs every flow of the `e2e` directory (UI-RN-33) and captures, for the full set of elements and states of the palette, the bounding box of the element whose `testID` is `<ID>`, once from the app rendering the state's sample and once for each component's state story. It never compares with a react-native-web baseline.
A capture equals an emulator baseline (UI-RN-41) when it has the baseline's size and at most the `tolerance` share of its pixels differs; a capture of another size is a difference.

### UI-RN-41 — The emulator baselines are the emulator's own rendering of the state samples, stored apart from the react-native-web set
- **kind:** req
- **depends:** UI-RN-3, UI-RN-16, UI-RN-18, UI-RN-32, UI-WEB-25, UI-WEB-26, UI-WEB-38

An emulator baseline is the capture of the emulator job of a state sample, stored as `<baselines>/emulator/<ID>/<state>.png`; only the Designer's samples define one, and a component is compared with it. The job proposes baselines and never writes into the `baselines` directory, and they are produced by the job in CI only, as UI-WEB-26 says for the web set.
The job publishes the proposed baselines, the story captures and the difference images in its `--out` directory as a job artifact whether it passes or fails, and the Designer commits the proposed baselines as UI-WEB-38 says.

### UI-RN-42 — The emulator leg prints one finding per line, and a state without an emulator baseline is a finding, not a pass
- **kind:** req
- **depends:** UI-RN-26, UI-RN-32, UI-RN-41, UI-WEB-30

The findings are `MISSING-BASELINE <ID> <state>` (no emulator baseline yet, so the first run on a runner with the device reports every state), `STALE-BASELINE <ID> <state>` (the sample capture differs from the baseline), `MISMATCH <ID> <state>` (a story capture differs from it), `MISSING-STORY`, `NO-ROOT` and `FLOW-FAILED <flow>`, sorted and printed as UI-WEB-30 says, with exit 1; the `STALE-BASELINE` line stays `STALE-BASELINE <ID> <state>` and carries no ` max-delta=<D> pixels=<K>` suffix.
A clean run prints `ui-rn-emulator: OK (<N> captures)` and exits 0. A finding is a defect of the release run; the react-native-web run of UI-RN-26 is judged independently.

### UI-RN-33 — The end-to-end flows are Maestro flows in the `e2e` directory
- **kind:** req
- **depends:** UI-RN-3, UI-RN-32, UI-RN-35

The end-to-end tool is Maestro: a flow is a Maestro YAML file under the `e2e` directory, and the emulator leg runs them with the Maestro command line at the version recorded in UI-RN-35. The tool is not Detox.
Flows run only in the emulator job; no flow runs on a merge request.

### UI-RN-34 — `--renderer <module>` and `--device <path>` replace the browser and the device path for the layer's own tests, and nothing else can
- **kind:** req
- **depends:** UI-RN-20, UI-RN-25, UI-RN-26, UI-RN-30, UI-WEB-41

`compare --renderer <module>` loads the named module in place of the real browser, and the emulator job script takes `--device <path>` in place of `/dev/kvm`; both exist for the tests only, as UI-WEB-41 says for the renderer.
No environment variable selects either, and the jobs of the layer never pass them: a CI run always renders with the real browser and checks the real device.

### UI-RN-35 — The tool versions are exact, current stable, and recorded in one table of the layer's README
- **kind:** req
- **depends:** UI-WEB-22, UI-RNA-20

The README table lists Node, ESLint, the TypeScript parser, Storybook, react-native-web, Playwright, `@axe-core/playwright`, axe-core (UI-RNA-20), pnpm, Yarn, Maestro, the Android system image and the CI image tags, each with one exact version, never a range or `latest`. The table is the only place a version is stated: the CI fragments and the install commands read or repeat it from there, as UI-WEB-22 says.
Playwright and its browser build are paired: the CI image carries the browser build of the recorded Playwright version.
The table also records the versions of the Android `emulator` and `platform-tools` packages, and the emulator job checks the installed ones against it: a different version fails the job with a message naming both, so the emulator build behind the emulator baselines never changes unseen.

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

### UI-RN-43 — The emulator leg recognises a state story only in a literal form, and a story it misses is a `MISSING-STORY`
- **kind:** req
- **depends:** UI-RN-15, UI-RN-20, UI-RN-32, UI-RN-42

The emulator leg reads the `<stem>.stories.*` file beside each component as text. A file holds the state story of `<ID>` and `<state>` when `ds` is the string literal `<ID>` and `state` is the string literal `<state>` (single or double quoted) in one parameters object, in either order, with no `{` or `}` between the two keys.
A story whose `ds` or `state` comes from a constant, a spread or a nested object is not recognised by this leg and is reported as `MISSING-STORY <component> <ID> <state>`, whereas the react-native-web leg reads the Storybook index (UI-RN-20); the literal form of UI-RN-15 is what makes the two legs agree.

### UI-RN-44 — The consumer's app opens a capture deep link built from `UI_RN_CAPTURE_URL` and shows exactly one sample or story
- **kind:** req
- **depends:** UI-RN-16, UI-RN-19, UI-RN-32

The emulator job opens an Android VIEW intent whose URL is the template of the variable `UI_RN_CAPTURE_URL` (default `uirn://capture/{kind}/{id}/{state}?component={component}`) with each placeholder percent-encoded: `{kind}` is `sample` or `story`, `{id}` the element ID, `{state}` the state name, `{component}` the component's repo-relative path (empty for a sample).
The layer ships no app: the consumer's app handles the link, shows only that sample or story, and gives its root the `testID` of the element ID (UI-RN-16), which Android exposes as the resource id the capture looks up.

### UI-RN-45 — `UI_RN_CAPTURE_TIMEOUT_MS` bounds the wait for the root element, and an element not found in time is `NO-ROOT`
- **kind:** req
- **depends:** UI-RN-42, UI-RN-44

After a capture link opens, the leg waits for the element of the ID for at most `UI_RN_CAPTURE_TIMEOUT_MS` milliseconds (default 15000). A value that is not a number of 0 or more is a usage error: exit 2 with one message naming the variable.
An element not found within the wait is reported as `NO-ROOT <file> <ID> <state>` (UI-RN-42), the file being the sample or the story file.

### UI-RN-46 — The job sets the emulator display to the `viewport` at 160 dpi, so one point is one pixel
- **kind:** req
- **depends:** UI-RN-3, UI-RN-32, UI-RN-41

Before the first capture the job sets the display size to the `viewport` of the config and the density to 160 dpi, so a capture is measured in points and has the same size on every emulator. A capture of another size than its emulator baseline is a difference (UI-RN-32), so a change of the density or of the `viewport` makes every emulator baseline stale.

### UI-RN-47 — The real react-native-web renderer is tested on a synthetic page, and the Storybook and react-native-web build is not tested in this repository
- **kind:** info
- **depends:** UI-RN-17, UI-RN-19, UI-RN-34

The tests of the layer run the real renderer, with its real browser, on a synthetic static page that stands for a built Storybook (its index, a sample, a state story, an error page); the Storybook build with the `react-native` alias and the preview template are not built here, because no consumer app exists in this repository.
So the first real run of that build is the consumer's, and a defect found there is a defect of the template or the renderer to be fixed in the layer.

### UI-RN-48 — The screenshot jobs install the consumer's dependencies by the lockfile, and refuse two lockfiles or none
- **kind:** req
- **depends:** UI-RN-22, UI-RN-25, UI-RN-26, UI-RN-31, UI-RN-35, UI-WEB-42

After `select` found a non-empty set (UI-RN-22) and before the pinned Playwright, Storybook and react-native-web go on top (UI-RN-35), both screenshot jobs install the consumer's dependencies (the Storybook framework builder, React Native) from the one lockfile in the repository root, with the frozen flag, by the rule of UI-WEB-42:
- `package-lock.json` runs `npm ci --no-audit --no-fund`;
- `pnpm-lock.yaml` runs `pnpm install --frozen-lockfile`;
- `yarn.lock` runs `yarn install --frozen-lockfile`.
More than one of the three files, or none of them, is a refusal with exit 2: the message names the lockfiles found, or the three that were looked for, and the job never falls back to an unlocked install. A `package.json` without a lockfile is the "none" case.
The emulator job installs none of the consumer's dependencies (it installs the SDK packages and Maestro, UI-RN-31), so this rule does not touch it.

### UI-RN-49 — `UI_RN_INSTALL` replaces the whole install command, and the job installs pnpm and Yarn at the recorded version
- **kind:** req
- **depends:** UI-RN-35, UI-RN-48, UI-WEB-43

The variable `UI_RN_INSTALL`, when set and not empty, is the whole install command of UI-RN-48, as `UI_RN_STORYBOOK_BUILD` is the whole build command: no lockfile is looked for, so neither refusal of UI-RN-48 applies, and the job installs no package manager for it. A consumer sets it in the project hook of the job, and it is independent of `UI_WEB_INSTALL`.
When the lockfile chose `pnpm` or `yarn`, the job first installs that tool at the exact version of the README table (UI-RN-35), never `latest`; the recorded Yarn is a 1.x release, the one whose flag is `--frozen-lockfile`. `npm` is the one shipped with the CI image's Node and has no row in the table.

### UI-RN-50 — The pinned Playwright, Storybook and react-native-web are installed with the package manager that installed the dependencies
- **kind:** req
- **depends:** UI-RN-35, UI-RN-48, UI-RN-49, UI-WEB-44

After the dependency install of UI-RN-48, the job puts `playwright@<version>`, `storybook@<version>` and `react-native-web@<version>` of UI-RN-35 on top with the tool the lockfile chose, so one package manager only ever writes the dependency tree, by the rule of UI-WEB-44:
- npm: `npm install --no-save --no-audit --no-fund <packages>`;
- pnpm: `pnpm add -D -w <packages>` when `pnpm-workspace.yaml` exists in the job's working directory, otherwise `pnpm add -D <packages>`;
- yarn: `yarn add -D -W <packages>`, always.
The flag `-w` makes pnpm add at a workspace root, where plain `pnpm add` refuses; outside a workspace pnpm refuses `-w`, so it is not passed there. Yarn accepts `-W` both in a workspace and in a plain project.
`pnpm add` and `yarn add` change the `package.json` and the lockfile of the job's checkout. The checkout is disposable, so the job never commits or publishes them.

### UI-RN-51 — With `UI_RN_INSTALL` set, the pinned tools still use the package manager of the one lockfile
- **kind:** req
- **depends:** UI-RN-48, UI-RN-49, UI-RN-50, UI-WEB-45

When `UI_RN_INSTALL` is set (UI-RN-49), the job still installs the pinned tools of UI-RN-50, and it picks their package manager by the lockfile it would have picked in UI-RN-48 if exactly one of the three lockfiles is present, by the rule of UI-WEB-45: an override never writes npm into a pnpm or Yarn tree. This lookup never refuses and never installs pnpm or Yarn.
Only when no lockfile or more than one is present are the tools installed with the npm command of UI-RN-50.
