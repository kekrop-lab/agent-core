### UI-RNA-1 — The React Native accessibility gate is the web gate run over the react-native-web rendering of the state stories
- **kind:** info
- **depends:** UI-A11Y-2, UI-WA-1, UI-RN-1, UI-RN-17, UI-RNA-22

The layer ships a blocking gate that checks, in a real browser, the part of the bar of UI-A11Y-2 that a machine can judge: the axe-core rules tagged WCAG 2.2 level A and AA, and a Tab walk for reachability, visible focus and no focus trap. It is the web gate (UI-WA-1) pointed at the DOM that react-native-web renders from the layer's Storybook (UI-RN-17).
The platform rules a machine cannot judge are in the topic file `stack/ui-react-native/a11y.md` (UI-RNA-22). Each fact of the gate says where it equals a fact of the web gate and which names differ.

### UI-RNA-2 — Every mechanism of the web gate that is not stack-neutral has a React Native counterpart, except the three of UI-RNA-3
- **kind:** req
- **depends:** UI-RNA-3, UI-RNA-4, UI-RNA-5, UI-RNA-6, UI-RNA-13, UI-RNA-14, UI-RNA-15, UI-RNA-17, UI-RNA-18, UI-RNA-19, UI-RNA-20, UI-RNA-21, UI-RNA-22, UI-WA-2, UI-WA-3, UI-WA-4, UI-WA-6, UI-WA-9, UI-WA-12, UI-WA-14, UI-WA-15, UI-WA-16, UI-WA-17, UI-WA-24, UI-WA-26, UI-RNA-7, UI-RNA-31

The counterpart of each mechanism, by the web fact it follows:
- the axe scan and the Tab walk per state story (UI-WA-2, UI-WA-6, UI-WA-9): UI-RNA-5, UI-RNA-13, UI-RNA-14;
- the blocking merge request and release jobs with the empty-run skip (UI-WA-3, UI-WA-4): UI-RNA-6, UI-RNA-7;
- the listed application screens (UI-WA-17): UI-RNA-15, UI-RNA-17; the network policy and the cut-off record (UI-WA-24, UI-WA-26): UI-RNA-18;
- the self-test with its fixtures (UI-WA-12): UI-RNA-19 and UI-RNA-4; the pinned tools (UI-WA-14): UI-RNA-20;
- the topic file with the index rows (UI-WA-15) and the statement of what the gate cannot prove (UI-WA-16): UI-RNA-22, UI-RNA-31 and UI-RNA-21.

### UI-RNA-3 — Two web mechanisms have no React Native counterpart, each for a stated reason
- **kind:** info
- **depends:** UI-RNA-21, UI-RN-29, UI-RN-32, UI-RNA-27

- A scan of the Android emulator leg (UI-RN-29, UI-RN-32): axe judges a DOM and the emulator has none, so the native accessibility tree is a review and QA judgement (UI-RNA-21).
- Anything from `stack/angular`: that layer has no accessibility mechanism of its own; the bar reaches it through `stack/ui` only.
The web layer's CSS rule that a focus style is never removed has its React Native form in UI-RNA-27.

### UI-RNA-4 — The gate's engine is shared with the web layer in `stack/ui/tooling`, and each layer passes a profile
- **kind:** req
- **depends:** UI-RNA-5, UI-RNA-19, UI-WA-7, UI-WA-12, UI-WA-25, UI-RN-3, UI-RN-19

The in-page keyboard agent, the axe call, the scan loop, the screen code, the self-test and the text of its fixture pages live in the modules `ui-a11y-core.cjs` and `ui-a11y-fixtures.cjs` of `stack/ui/tooling`, as the screenshot engine lives in `ui-screenshots-core.cjs`. `ui-web-a11y.cjs` and `ui-rn-a11y.cjs` each pass a profile: the layer's config loader, the attribute that tags a root element (`data-ds` for the web, `data-testid` for React Native, UI-RN-19), the way a story's `ds` and `state` are read, the tool name in the output and the names of the variables.
The fixture text takes the root attribute from the profile, so the React Native self-test tags its fixture elements with `data-testid`. The commands, finding lines and exit codes of the web gate stay as UI-WA-7 states them; only the module that holds the code is shared.

### UI-RNA-5 — The states checked are the state stories of the elements of the run, as the React Native screenshot jobs enumerate them
- **kind:** req
- **depends:** UI-RNA-1, UI-WA-2, UI-RN-15, UI-RN-19, UI-RN-20, UI-RN-21, UI-RNA-15

For each element of the run and each state of its current spec the gate checks the story with that `ds` and `state` (UI-RN-15) of each component that declares the element, in the built Storybook, as UI-WA-2 says. The elements are those printed by `select` of `ui-rn-screenshots.cjs` (UI-RN-21); the root of a story is the first element tagged with the element ID as UI-RN-19 defines.
A state is checked whether or not it has a baseline. The Designer's samples are not checked, because the gate judges the product. A story page without the tagged element is `NO-ROOT` and a state without a story is `MISSING-STORY`, printed as UI-RN-20 prints them. A screen of the application is checked besides the stories only when the consumer lists it (UI-RNA-15).

### UI-RNA-6 — The job `ui-react-native-a11y` runs on merge request pipelines and `ui-react-native-a11y-release` on the release checkpoints, both blocking
- **kind:** req
- **depends:** UI-RNA-5, UI-WA-3, UI-RN-21, UI-RN-25, UI-RN-26, UI-RN-28

`.claude/stack/ui-react-native/ci/ui-rn-a11y.yml` defines `ui-react-native-a11y`, with a `rules:` entry for merge-request-event pipelines only, and `ui-react-native-a11y-release`, on a push to the release branch (`chore/release-v<X.Y.Z>`) and on the release tag (`v<X.Y.Z>`), never on a merge request or a task branch. Both are in the `verify` stage; the first is `interruptible`, the release one is not. Neither has `allow_failure`, so both block, and a finding of the release run is a defect of the release (UI-RN-26).
Both run `.claude/stack/ui-react-native/tooling/ui-rn-a11y-job.sh`, with the mode `mr` (`select --target` with the merge request's target branch) or `full` (`select --full`), as UI-RN-21 says. Each job extends the hook `.<job>-project` (UI-RN-28).

### UI-RNA-7 — A run with no element and no listed screen ends green at once, before the install, the Storybook build and the browser
- **kind:** req
- **depends:** UI-RNA-6, UI-RNA-15, UI-WA-4, UI-RN-22, UI-RN-23

When `select` prints `ui-rn-screenshots: skipped (no affected element)` (UI-RN-22) and the `screens` list is empty (UI-RNA-15), the job prints `ui-rn-a11y: skipped (no affected element)` and exits 0 before it installs, builds Storybook, runs the self-test or starts a browser.
The job runs the `select` of `ui-rn-screenshots.cjs` itself, so the set of a merge request is the one the screenshot job gets, with the refusals of UI-RN-23.

### UI-RNA-8 — With a non-empty set the job installs, builds, starts the application, self-tests, scans and stops the application, in this order
- **kind:** req
- **depends:** UI-RNA-7, UI-RNA-16, UI-RNA-19, UI-RNA-20, UI-WA-5, UI-RN-25, UI-RN-48, UI-RN-49, UI-RN-50, UI-RN-51, UI-RNA-11

The job installs the consumer's dependencies and then the pinned tools (UI-RNA-20) by the rules of UI-RN-48 to UI-RN-51, with the same variable `UI_RN_INSTALL`; builds Storybook with the command of `UI_RN_STORYBOOK_BUILD` (default of UI-RN-25), only when the set of elements is not empty; starts the application, only when screens are listed; runs the self-test (UI-RNA-19); runs the scan (UI-RNA-11); and stops the application whatever the result.
The self-test runs before the scan, on every run with a non-empty set, and a status other than 0 ends the job there with that status: no scan result is then trusted. The order is that of UI-WA-5.

### UI-RNA-9 — The jobs run in the image of `UI_RN_IMAGE` and publish `ui-rn-a11y/` whether they pass or fail
- **kind:** req
- **depends:** UI-RNA-6, UI-WA-5, UI-RN-27, UI-RNA-18

The image is the variable `UI_RN_IMAGE` with the default of UI-RN-27; a consumer who changes it sets it in the hook of each of the two a11y jobs, as the screenshot jobs have theirs. The image carries git and Node.
Each job publishes the directory `ui-rn-a11y/` as an artifact with `when: always`: the element list and, per checked state, the raw result of axe as JSON, together with the files of UI-RNA-18.

### UI-RNA-10 — Both a11y jobs run the Playwright version preflight first, before the self-test and the scan
- **kind:** req
- **depends:** UI-RNA-6, UI-RN-27, UI-RN-52, UI-RN-53, UI-WA-23

`ui-react-native-a11y` and `ui-react-native-a11y-release` run Playwright on the image of `UI_RN_IMAGE`, so each begins with the preflight of UI-RN-52, before the fetch, `select`, the install, the Storybook build, the start of the application, the self-test and the scan; the script `ui-rn-a11y-job.sh` runs it through the mode `preflight` of the screenshot script, as UI-WA-23 does for the web.
A version mismatch or an unreadable image tag fails the job with the same lines and the same exit code as UI-RN-53 (prefix `ui-rn-screenshots:`), with nothing fetched, installed or built.

### UI-RNA-11 — Findings are printed one per line, sorted in byte order, and a clean run prints one OK line
- **kind:** req
- **depends:** UI-RNA-4, UI-RNA-5, UI-RNA-13, UI-RNA-14, UI-WA-7, UI-RN-20

The command is `node .claude/stack/ui-react-native/tooling/ui-rn-a11y.cjs scan --elements <file> --out <dir> [--storybook <dir>]` (default `storybook-static`), the file being the element list of `select`. The finding lines are those of UI-WA-7 with the same fields: `AXE <component> <ID> <state> <rule-id> <target>`, the three `KEYBOARD-` lines, and `MISSING-STORY` and `NO-ROOT` as UI-RN-20 prints them.
All lines are sorted by line text in byte order. With none, the output is `ui-rn-a11y: OK (<N> states)`, N being the number of stories and screens checked, and exit 0. `scan` and `self-test` have no option and read no variable that skips a check or substitutes a stub browser.

### UI-RNA-12 — The exit codes are 0 clean, 1 findings or a failed run, 2 a usage error or a bad config
- **kind:** req
- **depends:** UI-RNA-11, UI-WA-8, UI-RN-3

`scan` and `self-test` exit 0 when clean and 1 when there is a finding, when the browser cannot start, when a story fails to render or when the built Storybook has no readable `index.json`; the last three print one message line to standard error and no OK line. They exit 2 on a usage error or a bad config (UI-RN-3), including an `--out` inside the `baselines` directory, as UI-WA-8 says for the web.
The job passes the exit status through, so a status other than 0 turns it red.

### UI-RNA-13 — The axe scan covers the root element of the story with the rules tagged WCAG 2.2 A and AA, and every violation node is a finding
- **kind:** req
- **depends:** UI-RNA-5, UI-WA-6, UI-RN-19, UI-A11Y-2

The page of the story is rendered as UI-RN-19 renders it (deterministic, pseudo-locale off, at the `viewport` size of the config). axe-core runs on the first element tagged with the element ID with exactly the rule tags of UI-WA-6; best-practice and experimental rules are not run.
Every node of every violation is a finding, with no allowlist and no severity threshold. Results that axe reports as `incomplete` are no finding and are kept in the artifact JSON only. A name or a role that a component sets but react-native-web does not render into the DOM is seen by axe as missing and is a finding.

### UI-RNA-14 — The keyboard walk, its three findings and its cap are those of the web gate, over the react-native-web DOM
- **kind:** req
- **depends:** UI-RNA-5, UI-RNA-18, UI-WA-9, UI-WA-10, UI-WA-11, UI-WA-26, UI-A11Y-3, UI-A11Y-4

The walk presses Tab from the start of the page and judges each element focus lands on, by UI-WA-9: which elements are interactive, the cap of 200 presses, the radio group. `KEYBOARD-UNREACHABLE`, `KEYBOARD-FOCUS-NOT-VISIBLE` and `KEYBOARD-TRAP` mean what UI-WA-10 and UI-WA-11 say, including the Escape-then-Tab release and the target path.
A walk cut off at the cap is no finding and is recorded as UI-WA-26 says, in the file of UI-RNA-18. The walk is the hardware-keyboard rule of UI-A11Y-3 and UI-A11Y-4 as a browser can judge it; the keyboard of a device is not walked.

### UI-RNA-15 — The `screens` key of `.claude/ui-react-native.json` lists the screens of the application's react-native-web build, in the schema of the web gate
- **kind:** req
- **depends:** UI-RN-3, UI-RNA-1, UI-WA-17, UI-RNA-16, UI-RN-44

`screens` is an array, empty by default; an absent key or an empty array means the gate checks the element states only. Each entry has `id`, `path` and optional `steps`, with the rules and the usage errors of UI-WA-17, the error exiting 2 with one message naming the key (UI-RN-3).
A screen is a page of the application served by its react-native-web build at the base URL (UI-RNA-16). The layer ships no app and no web build of it; a consumer whose application has no react-native-web build lists no screen, and the gate then checks the element states only. The emulator capture link of UI-RN-44 shows a sample or a story and is not a screen.

### UI-RNA-16 — The consumer gives the command that starts the application's web build and its base URL, and the job waits until the URL answers
- **kind:** req
- **depends:** UI-RNA-15, UI-WA-18

The variables are `UI_RN_APP_START` (the whole command that starts the web build), `UI_RN_APP_URL` (its base URL) and `UI_RN_APP_TIMEOUT` (whole seconds to wait, default 120), set in the project hook of the job; the first two have no default. With screens listed and either of them unset or empty, the job prints one message naming it and exits 2 before the install.
The start, the readiness poll, the two exit-1 messages (with the prefix `ui-rn-a11y:`) and the stop of the process are those of UI-WA-18.

### UI-RNA-17 — A screen is opened, its steps are run, and the whole page is scanned and walked, with the finding lines of the web gate
- **kind:** req
- **depends:** UI-RNA-13, UI-RNA-14, UI-RNA-15, UI-RNA-16, UI-WA-19, UI-WA-20, UI-WA-21

A screen is opened under `UI_RN_APP_URL` at the `viewport` of the config, and its steps, the axe scan and the walk are those of UI-WA-19 with the whole document as the root. Its findings are the lines of UI-WA-20 (`AXE - screen <id> <rule-id> <target>`, the three keyboard lines, `SCREEN-FAILED - screen <id> status <n>` and `SCREEN-FAILED - screen <id> step <i>`).
Every listed screen is checked on every run of both jobs, since the change cannot be tied to a screen (UI-WA-21), together with the elements each run selects.

### UI-RNA-18 — The browser reaches only the origin of the application and local pages, and the artifact records the aborted requests and the cut-off walks
- **kind:** req
- **depends:** UI-RNA-9, UI-RNA-16, UI-WA-24, UI-WA-26

The request policy is that of UI-WA-24 with the origin of `UI_RN_APP_URL`: every other request is aborted, recorded in `ui-rn-a11y/blocked-requests.txt` as the URL and the state it was made for, and is no finding by itself.
A state whose walk is cut off at its cap is recorded in `ui-rn-a11y/walk-cut-off.txt`, as UI-WA-26 says for the web.

### UI-RNA-19 — A self-test runs the checks on a broken and a clean fixture and on three screens, and fails unless the findings are exactly the expected ones
- **kind:** req
- **depends:** UI-RNA-4, UI-RNA-8, UI-WA-12, UI-WA-13, UI-WA-22

`node .claude/stack/ui-react-native/tooling/ui-rn-a11y.cjs self-test` runs the page checks and the screen code of `scan` on the shared fixture pages (UI-RNA-4) with no Storybook and no consumer config, and expects the findings of UI-WA-12 and UI-WA-22: `AXE` with rule `image-alt`, one `KEYBOARD-UNREACHABLE`, one `KEYBOARD-FOCUS-NOT-VISIBLE` and one `KEYBOARD-TRAP` for the broken element, `AXE` with rule `button-name` and `SCREEN-FAILED` with `step 1` for the screens, and none for the clean element and the clean screen.
It passes only when the findings are exactly these, prints `ui-rn-a11y: self-test OK` and exits 0, otherwise it prints the difference and exits 1. The fixture elements are tagged with `data-testid`, the form a `testID` takes in react-native-web. The job runs it before the scan (UI-RNA-8).

### UI-RNA-20 — `@axe-core/playwright` and `axe-core` are pinned in the README table of the layer and installed by the job
- **kind:** req
- **depends:** UI-RN-35, UI-RN-50, UI-WA-14

The README table of UI-RN-35 has the rows `@axe-core/playwright` and `axe-core`, each with one exact version, the same pair as in the table of the web layer. The a11y jobs install both with the package manager chosen by the lockfile, in the same command as `playwright`, `storybook` and `react-native-web` (UI-RN-50), so a consumer's `package.json` need not list them.
The job script reads no other copy of those versions than the table's, and a test keeps the script and the fragment equal to the table.

### UI-RNA-21 — The gate proves only what axe and the walk can decide on the react-native-web DOM, and leaves the rest of the bar to review and QA
- **kind:** info
- **depends:** UI-RNA-1, UI-RNA-14, UI-RNA-29, UI-WA-16, UI-A11Y-5, UI-A11Y-6, UI-A11Y-7, UI-RNA-15

A clean run does not prove WCAG 2.2 AA, for the reasons of UI-WA-16, and it does not prove the native app: the react-native-web DOM is not the native accessibility tree, so what VoiceOver or TalkBack announce, the focus order of a device, hardware keyboard behaviour on a device and the native rendering of a focus look are not checked.
Reduced motion (UI-A11Y-5), colour as the only carrier (UI-A11Y-6), the quality of a name beyond what axe tests (UI-A11Y-7) and the platform rules of UI-RNA-29 are review and QA judgements. A screen not listed (UI-RNA-15) and a state not reached by a click or a key press are not scanned.

### UI-RNA-22 — `a11y.md` holds the findings, the walk, the self-test and the platform rules, each under a stable anchor
- **kind:** req
- **depends:** UI-RNA-11, UI-RNA-14, UI-RNA-17, UI-RNA-19, UI-RNA-23, UI-RNA-24, UI-RNA-25, UI-RNA-27, UI-RNA-28, UI-RNA-30, UI-WA-15

The layer ships the topic file `stack/ui-react-native/a11y.md` under the anchors `findings` (what each line of UI-RNA-11 and UI-RNA-17 means and what clears it), `walk` (UI-RNA-14), `self-test` (UI-RNA-19), `names` (UI-RNA-23 and UI-RNA-24), `focus` (UI-RNA-25 to UI-RNA-27), `motion` (UI-RNA-28) and `size` (UI-RNA-30).
A finding is cleared by changing the component or the application, never the checks, the fixtures or the self-test's expectation.

### UI-RNA-31 — `stack/ui-react-native/index.md` routes `a11y.md` to the designer, coder, reviewer and qa roles
- **kind:** req
- **depends:** UI-RNA-22, UI-WA-15

The index has one on-demand row per role for `a11y.md`, each with a non-empty `when`: `designer`, when drawing a state that can take focus, an animation or a control (`a11y.md#focus`, `a11y.md#motion`, `a11y.md#size`); `coder`, when `ui-react-native-a11y` or `ui-react-native-a11y-release` is red or when a screen or component is created or changed (`a11y.md#findings`, `a11y.md#names`); `reviewer`, when the diff touches a screen or a component (`a11y.md#names`, `a11y.md#focus`, `a11y.md#motion`); `qa`, when verifying the accessibility or the keyboard behaviour of an interface (`a11y.md#walk`, `a11y.md#self-test`).

### UI-RNA-23 — Every interactive element has an accessible name and a role, set with `accessibilityLabel` and `accessibilityRole`
- **kind:** req
- **depends:** UI-A11Y-7, UI-RNA-13, UI-RNA-29

An interactive element (a `Pressable`, a touchable, a text input, a switch) sets `accessibilityRole` to what it is (`button`, `link`, `switch`, `checkbox`, `radio`, `tab`), because the role tells assistive technology what the element is. An element that shows an icon and no text sets `accessibilityLabel`, the name that assistive technology announces (UI-A11Y-7); an element with visible text is named by it, and an `accessibilityLabel` on such an element contains that text.
`axe` sees a missing name or role on the react-native-web DOM (UI-RNA-13); the quality of the name and what a device announces are review judgements (UI-RNA-29).

### UI-RNA-24 — A state that colour conveys also reaches the accessibility tree through `accessibilityState`
- **kind:** req
- **depends:** UI-A11Y-6, UI-RNA-23, UI-RNA-29

A selected, checked, disabled, expanded or busy element sets the matching key of `accessibilityState`, so the state is announced and not only drawn (UI-A11Y-6).
That the state reaches the tree is a review judgement (UI-RNA-29).

### UI-RNA-25 — The reading order and the tab order are the logical order of the screen, and an interactive element is never inside a grouped one
- **kind:** req
- **depends:** UI-A11Y-3, UI-RNA-14, UI-RNA-29

The siblings of a component stand in the component tree in the logical order of the screen, and layout is not used to show them in another order (`row-reverse`, `column-reverse`, absolute positioning), because a platform takes the order of a hardware keyboard or a screen reader from the tree, from the position on screen or from both.
An element set `accessible` is one stop for a screen reader and hides the stops inside it, so no interactive element is placed inside one. The Tab walk checks reachability on the react-native-web DOM (UI-RNA-14), not the order on a device (UI-RNA-29).

### UI-RNA-26 — Whatever takes focus on a device can be left by the platform's own gesture or key
- **kind:** req
- **depends:** UI-A11Y-3, UI-RNA-29

An overlay (a modal, a sheet, a menu) closes from the platform's dismiss action: the system back on Android, the Escape key of a hardware keyboard and the escape gesture of iOS. A `Modal` sets `onRequestClose`, and a custom overlay offers a close control that a screen reader and a keyboard reach.
When a screen change or an overlay opens, focus moves into it and returns to the element that opened it when it closes. That this holds on a device is a review judgement (UI-RNA-29).

### UI-RNA-27 — Focus is visible: the focused look is a style object of the Designer, applied on focus, and a component never removes the platform's mark without one
- **kind:** req
- **depends:** UI-A11Y-4, UI-RN-4, UI-RNA-14, UI-RNA-29

The Designer draws the focused look of an element that can take focus as a style object from tokens in the element's spec (UI-RN-4), and the component applies it from the `onFocus` and `onBlur` of the element. A component does not hide the mark that the platform or the browser draws unless it draws a visible replacement.
The walk judges the look as a pixel change on the react-native-web DOM (UI-RNA-14); that the mark shows on a device is a review judgement (UI-RNA-29).

### UI-RNA-28 — With the platform's reduce-motion setting on, a component plays no animation
- **kind:** req
- **depends:** UI-A11Y-5, UI-RNA-29, UI-RN-19

The setting is read from `AccessibilityInfo.isReduceMotionEnabled()` when the component starts and followed through the `reduceMotionChanged` event (iOS Reduce Motion, Android Remove animations). With it on, a state change that animates moves, resizes or fades instantly instead, whatever the animation library.
The screenshots and the gate render with animation off (UI-RN-19), so a component that ignores the setting passes them: this is a review judgement (UI-RNA-29), consistent with UI-A11Y-5.

### UI-RNA-29 — The platform rules of the layer are review and QA judgements, except what the gate sees in the react-native-web DOM
- **kind:** info
- **depends:** UI-RNA-13, UI-RNA-14, UI-RNA-21, UI-RNA-23, UI-RNA-24, UI-RNA-25, UI-RNA-26, UI-RNA-27, UI-RNA-28, UI-RNA-30

The gate sees a missing name or role (UI-RNA-13), an unreachable element, a missing focus change and a trap (UI-RNA-14). The rules of UI-RNA-23 to UI-RNA-28 and UI-RNA-30 are otherwise checked by the Reviewer on the diff and by QA on a device or an emulator, each as a judgement and not a finding, as UI-RNA-21 says.

### UI-RNA-30 — Touch target and font scale are rules of the bar in their native form, held in the platform facts and not restated
- **kind:** info
- **depends:** UI-A11Y-2, UI-RN-37, UI-RN-39

The touch target size (UI-RN-37) and the largest font scale (UI-RN-39) are the React Native form of the bar of UI-A11Y-2: a miss is a defect of the product, not a matter of taste. Their values and the way they are judged are in those two facts and in `style.md#platform`, which `a11y.md#size` links to.
