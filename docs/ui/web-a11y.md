### UI-WA-1 — The web accessibility gate is a blocking CI check of the keyboard and focus rules and of the axe rules of WCAG 2.2 AA
- **kind:** info
- **depends:** UI-A11Y-2, UI-A11Y-3, UI-A11Y-4, UI-WEB-1, UI-WEB-33, UI-WEB-34

The layer ships a gate that checks, in a real browser, the part of the bar of UI-A11Y-2 that a machine can judge: the rules of axe-core tagged WCAG 2.2 level AA, and a keyboard walk for reachability, visible focus and no focus trap (UI-A11Y-3, UI-A11Y-4).
The gate is the web platform's own terms for those rules, as `stack/ui/accessibility.md#scope` leaves the mechanics to the platform layers. It follows the model of the screenshot jobs (UI-WEB-33, UI-WEB-34) wherever it can, and each fact says so where it does.

### UI-WA-2 — The states checked are the state stories and the combination stories of the elements of the run, as the screenshot jobs enumerate them
- **kind:** req
- **depends:** UI-WA-1, UI-WA-17, UI-PAL-11, UI-PAL-22, UI-WEB-18, UI-WEB-29, UI-WEB-31, UI-WEB-27, UI-WEB-125, UI-WEB-267, UI-WEB-268, UI-WA-67

The gate always checks, for each element of the run and each state of its current spec (the resolved states of UI-PAL-11, so no state that the element drops with `dropStates`, UI-PAL-22) that has a visual (UI-WA-67), the story with that `ds` and `state` (UI-WEB-18) of each component that declares the element, in the built Storybook, as UI-WEB-29 pairs them. The elements of the run are those of `select` (UI-WEB-31).
A combination story (UI-WEB-267) of such a component is checked like a state story of the element and is named by the token of UI-WEB-268; a combination story that names an undeclared state (UI-WEB-125) or a state with `noVisual` (UI-WA-67) is not checked. A state is checked whether or not it has a baseline, because the check judges the story and not its pixels. The Designer's sample files are not checked: the gate judges the product. A screen of the application is checked besides the element states only when the consumer lists it (UI-WA-17).

### UI-WA-3 — The job `ui-web-a11y` runs on merge request pipelines that change one of its inputs and on default-branch pushes, and `ui-web-a11y-release` on the release checkpoints, both blocking
- **kind:** req
- **depends:** UI-WA-2, UI-WA-46, UI-WEB-23, UI-WEB-31, UI-WEB-32, UI-WEB-33, UI-WEB-34, CI-FP-1, CI-FP-2, CI-FP-3, CI-FP-4

`.claude/stack/ui-web/ci/ui-web-a11y.yml` defines `ui-web-a11y`, with a `rules:` entry for merge-request-event pipelines, filtered by its input list (CI-FP-1, CI-FP-2, CI-FP-4), and one for a push to the default branch, unfiltered (CI-FP-3), and `ui-web-a11y-release`, on a push to the release branch (`chore/release-v<X.Y.Z>`) and on the release tag (`v<X.Y.Z>`), never on a merge request or a task branch. Both are in the `verify` stage; `ui-web-a11y` is `interruptible`, the release one is not. Neither has `allow_failure`, so both block, and a finding of the release run is a defect of the release (UI-WEB-34).
`ui-web-a11y` runs `select --target` with the merge request's target branch on a merge request pipeline and `select --full` on a default-branch push, and the release job runs `select --full`, as UI-WEB-31 says. The release job passes `--release` to `scan` and `ui-web-a11y` never does, on a default-branch push too (UI-WA-46). Each job extends the hook `.<job>-project` (UI-WEB-23).

### UI-WA-4 — A run with no element, no selected screen and no route coverage ends green at once, before the install, the Storybook build and the browser
- **kind:** req
- **depends:** UI-WA-3, UI-WA-17, UI-WA-18, UI-WA-39, UI-WA-44, UI-WA-93, UI-WA-94, UI-WEB-32, UI-WEB-36

When `select` names no element (UI-WEB-32), no listed screen is selected (none is listed, UI-WA-17, or the run leaves every one out, UI-WA-93, UI-WA-94) and route coverage is off (`UI_WEB_ROUTES` unset or empty, UI-WA-39), the job prints `ui-web-a11y: skipped (no affected element)` and exits 0 before it installs, builds Storybook, runs the self-test or starts a browser. With route coverage on the early exit is not taken (UI-WA-44), because the routes of the application are then checked on every run. With screens listed, the check of the settings of UI-WA-18 comes before this exit.
The job runs the `select` of `ui-web-screenshots.cjs` itself, so the set of a merge request is the one the screenshot job gets, with the refusals of UI-WEB-36.

### UI-WA-5 — The job installs, self-tests, scans, and publishes `ui-web-a11y/` whether it passes or fails
- **kind:** req
- **depends:** UI-WA-3, UI-WA-4, UI-WA-7, UI-WA-12, UI-WA-14, UI-WA-44, UI-WA-93, UI-WEB-35, UI-WEB-42, UI-WEB-43, UI-WA-105, UI-WA-106

With a non-empty set of elements or of selected screens (UI-WA-93), or with route coverage on (UI-WA-44), the job, unless it ends early (UI-WA-105), in order: installs the consumer's dependencies by the rules of UI-WEB-42 and UI-WEB-43, with the same variable `UI_WEB_INSTALL`, and no tool, because the pinned tools are in the image (UI-WA-14); builds Storybook with the command of `UI_WEB_STORYBOOK_BUILD`, only when the set of elements is not empty; starts the application, only when a screen is to be scanned; runs the self-test when anything is scanned (UI-WA-12, UI-WA-106); runs `scan` (UI-WA-7); stops the application.
The image is the variable `UI_WEB_IMAGE`, with the default of UI-WEB-35; a consumer who changes it sets it in the hook of each of the two a11y jobs, as the screenshot jobs have theirs. The job publishes the directory `ui-web-a11y/` as an artifact with `when: always`: the element list and, per checked state, the raw result of axe as JSON.

### UI-WA-6 — The axe scan covers the root element of the story with the rules tagged WCAG 2.2 A and AA, and every violation node is a finding
- **kind:** req
- **depends:** UI-WA-2, UI-WEB-27, UI-WEB-28, UI-A11Y-2, UI-WA-83

The page of the story is rendered as in UI-WEB-28 (deterministic, pseudo-locale off, at the `viewport` size). axe-core runs on the first element tagged with the element ID (UI-WEB-27), less the frames of UI-WA-83, with exactly the rule tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa`. Best-practice and experimental rules are not run.
Every node of every violation is a finding, with no allowlist and no severity threshold: any violation fails. Results that axe reports as `incomplete` (it cannot decide) are no finding and are kept in the artifact JSON only.

### UI-WA-7 — Findings are printed one per line, sorted in byte order, with exit 1; a clean run prints one OK line
- **kind:** req
- **depends:** UI-WA-6, UI-WA-46, UI-WEB-30, UI-WA-67

The command is `node .claude/stack/ui-web/tooling/ui-web-a11y.cjs scan --elements <file> --out <dir> [--storybook <dir>] [--release]` (default `storybook-static`), the file being the element list of `select`. The finding lines are, each with the fields separated by one space:
- `AXE <component> <ID> <state> <rule-id> <target>`: `rule-id` is axe's rule id, `target` the entries of axe's target joined with ` >> `;
- `KEYBOARD-UNREACHABLE <component> <ID> <state> <target>`, `KEYBOARD-FOCUS-NOT-VISIBLE <component> <ID> <state> <target>` and `KEYBOARD-TRAP <component> <ID> <state> <target>`, as the keyboard walk defines them;
- `MISSING-STORY <component> <ID> <state>` and `NO-ROOT <file> <ID> <state>`, exactly as UI-WEB-30 prints them (`DEBT-MISSING-STORY`: UI-WA-46). Also: UI-WA-67.
`component` is named as UI-WEB-30 names it. All lines are sorted by line text in byte order. With none, output is `ui-web-a11y: OK (<N> states)`, N being the number of stories and screens checked, and exit 0.

### UI-WA-8 — The exit codes are 0 clean, 1 findings or a failed run, 2 a usage error or a bad config
- **kind:** req
- **depends:** UI-WA-7, UI-WEB-3, UI-WEB-30, UI-SCB-2, UI-LAY-16, UI-LAY-17, UI-LAY-19, UI-WA-48, UI-WA-111, UI-WA-113, UI-WA-114

`scan` and `self-test` exit 0 when clean, and 1 when there is at least one finding, when the browser cannot start, when a story fails to render, or when the built Storybook has no readable `index.json`; the last three print one message line to standard error and no OK line. A story or screen state that did not open twice is a finding (UI-WA-111, UI-WA-48) and the run goes on (UI-LAY-16); so is one that froze twice (UI-WA-113). The stop of UI-LAY-17 exits 1 too, and a frozen page ends `self-test` with exit 1 (UI-WA-114). They exit 2 on a usage error or a bad config (UI-WEB-3), including an `--out` inside the `design/baselines` folder of an entity (UI-SCB-2).
The job passes the exit status through, so a status other than 0 turns it red. Neither command has an option or reads a variable that skips a check or substitutes a stub browser.

### UI-WA-9 — The keyboard walk presses Tab and judges each element focus lands on
- **kind:** req
- **depends:** UI-WA-2, UI-WA-6, UI-WA-7, UI-WA-33, UI-WA-35, UI-A11Y-3, UI-A11Y-4, UI-WA-60, UI-WA-69

The walk starts at the document start, presses Tab, and after each press records the active element. It ends when focus is on `body` or outside the root element of UI-WA-6, or after 200 presses (screens: UI-WA-69). The interactive elements are those inside the root that are rendered and not `disabled`, not `aria-disabled="true"`, not `inert` and without `tabindex="-1"`, and that are a link with `href`, `button`, `input` other than `type="hidden"`, `select`, `textarea`, `summary`, an element with `tabindex` or `contenteditable`, or one with an ARIA role of an interactive widget (`button`, `link`, `checkbox`, `radio`, `switch`, `tab`, `menuitem`, `menuitemcheckbox`, `menuitemradio`, `option`, `textbox`, `searchbox`, `combobox`, `slider`, `spinbutton`, `treeitem`).
A radio button counts as reached when any radio button of its group is.
For a screen state with a `dialog` (UI-WA-33) the root element is the dialog element and not the page, and the walk ends as UI-WA-35 says. See UI-WA-60.

### UI-WA-10 — An interactive element the walk never reaches, or reaches without a visible focus, is a finding
- **kind:** req
- **depends:** UI-WA-9, UI-WA-11, UI-WA-35, UI-WA-57, UI-WEB-28, UI-A11Y-3, UI-A11Y-4, UI-WA-61, UI-WA-64, UI-WA-70, UI-WA-71, UI-WA-79

`KEYBOARD-UNREACHABLE` names each interactive element of UI-WA-9, inside the root element of the walk (for a dialog, UI-WA-35, only inside it; for a modal story, UI-WA-61; never a focus guard of a story, UI-WA-64; for a screen walk, also UI-WA-70), on which focus never landed during a walk that was not cut off at its cap of presses (UI-WA-11). `KEYBOARD-FOCUS-NOT-VISIBLE` names each element on which focus landed and whose rendering did not change: the page region of the element's box extended by 8 CSS px is captured with the element focused and again after focus is removed (first leg of a screen walk: UI-WA-71), and equal pixels mean no visible focus. A state that emulates focus is not judged for this (UI-WA-57). The render is deterministic (UI-WEB-28), so the same sources give the same verdict.
The `target` of the keyboard findings is the path from the root element to the element, each step `tag:nth-child(<n>)` or `tag#<id>` when the element has an id, joined with ` > ` (UI-WA-79).

### UI-WA-11 — A focus that cannot be left is a `KEYBOARD-TRAP`, naming the element holding focus
- **kind:** req
- **depends:** UI-WA-9, UI-WA-35, UI-A11Y-3, UI-WA-62, UI-WA-69, UI-WA-73, UI-WA-81

Focus is trapped when, inside the root element, a Tab press lands on an element already visited in this walk before focus has left the root, or visited in the second leg of UI-WA-69 (UI-WA-73, UI-WA-81 excepted). The walk of a dialog (UI-WA-35) or of a modal story (UI-WA-62) is the exception: Tab returning to a visited element inside it is its expected end and never a `KEYBOARD-TRAP`. Before the finding, the walk presses Escape once and then Tab once more: if focus then lands on `body`, outside the root, or on an element not yet visited, there is no trap, so a dialog that closes on Escape is not one.
`KEYBOARD-TRAP` names the element that held focus when the walk gave up, once per state.
When the 200 presses of UI-WA-9 are used up and every press landed on a new element, the walk is cut off and not trapped: it is no finding, since a large legitimate page cannot clear it, and no `KEYBOARD-UNREACHABLE` is reported for the state, because the elements after the cap were not walked.

### UI-WA-12 — A self-test runs the same checks on a broken and a clean fixture and fails unless the findings are exactly the expected ones
- **kind:** req
- **depends:** UI-WA-6, UI-WA-9, UI-WA-10, UI-WA-11, UI-WA-7

`node .claude/stack/ui-web/tooling/ui-web-a11y.cjs self-test` opens two HTML pages from `file://`, with the page checks of `scan` and no Storybook. The broken fixture holds an image without a text alternative, an element with the role `button` and no `tabindex`, a focusable element whose focus style is removed, and a pair of controls that traps Tab and ignores Escape.
The expected findings are fixed in the self-test: `AXE` with rule `image-alt`, one `KEYBOARD-UNREACHABLE`, one `KEYBOARD-FOCUS-NOT-VISIBLE` and one `KEYBOARD-TRAP`. The self-test passes only when the broken fixture gives exactly these (a fixture rule other than the expected one fails it) and the clean fixture, which holds at least two interactive elements the walk reaches, gives none. It prints `ui-web-a11y: self-test OK` and exits 0, otherwise it prints the difference and exits 1.

### UI-WA-13 — The job runs the self-test before the scan, on every run that scans anything, so a harness that passes everything turns the job red
- **kind:** req
- **depends:** UI-WA-5, UI-WA-8, UI-WA-12, UI-WA-106

The job runs `self-test` in the CI image with the pinned tools, after the Storybook build and before `scan`, on every run that scans anything (UI-WA-106), and ends there with its exit status when it is not 0: no scan result is then trusted. The self-test is not part of the element set and is not skipped by an environment variable (UI-WA-8).
So a browser, an axe or a walk that silently finds nothing is caught in the same image and run that would have passed a consumer's states.

### UI-WA-14 — `@axe-core/playwright` and `axe-core` are pinned in the README table and carried by the image
- **kind:** req
- **depends:** UI-WEB-22, UI-WEB-23, TOOL-IMG-3

The README table of UI-WEB-22 has the rows `@axe-core/playwright` and `axe-core`, each with one exact version, the same as `@axe-core/playwright` requires. The image of `UI_WEB_IMAGE` carries `@axe-core/playwright@<version>` and `axe-core@<version>` of the table (TOOL-IMG-3), so the job installs nothing for them and a consumer's `package.json` need not list them.
The job script and the Dockerfile of the image hold no other copy of those versions than the table's, and a test keeps them equal to the table (UI-WEB-22).

### UI-WA-15 — `stack/ui-web/index.md` routes the findings of the gate to the coder and qa roles
- **kind:** req
- **depends:** UI-WA-7, UI-WA-9, UI-WA-12, UI-WEB-1

The layer ships the topic file `stack/ui-web/a11y.md`, with the anchor `findings` (what each line of UI-WA-7 means and what clears it), `walk` (what the keyboard walk judges, UI-WA-9..11) and `self-test` (UI-WA-12). The index has one row per role for it, each with an on-demand `when`: `coder`, when `ui-web-a11y` or `ui-web-a11y-release` is red or when a web screen or component is created or changed; `qa`, when verifying the keyboard behaviour or the accessibility of a web interface.
A finding is cleared by changing the component, never by changing the checks, the fixtures or the self-test's expectation.

### UI-WA-16 — The gate proves only what axe and the walk can decide, and leaves the rest of the bar to review and QA
- **kind:** info
- **depends:** UI-WA-1, UI-WA-2, UI-WA-6, UI-WA-17, UI-WA-26, UI-A11Y-5, UI-A11Y-6, UI-A11Y-7

A clean run does not prove WCAG 2.2 AA: axe decides only part of its success criteria, and the walk judges Tab alone, with no arrow-key widget behaviour, no screen reader and no zoom or reflow. Honouring reduced motion (UI-A11Y-5), colour as the only carrier (UI-A11Y-6) and the quality of an accessible name beyond what axe tests (UI-A11Y-7) are review and QA judgements, not findings of the gate.
A page of the application that is not in the `screens` list and is rendered by no state story, and a state reached by anything other than a click or a key press at the start of a listed screen (an error after typed input, a state behind a login), are not scanned unless the consumer lists a screen with steps for it, writes a state story for it, or has its start command serve that state.
The elements beyond the 200th tab stop of a state are not walked: a state whose walk is cut off at that cap (UI-WA-26) is not proved reachable, nor its focus proved visible, past the cap.

### UI-WA-17 — The `screens` key of `.claude/ui-web.json` lists application screens, each with an id, a path and optional steps, setup and states
- **kind:** req
- **depends:** UI-WA-1, UI-WA-27, UI-WA-28, UI-WA-31, UI-WA-33, UI-WA-38, UI-WA-40, UI-WA-45, UI-WA-92, UI-WEB-3

`screens` is an array, empty by default; an absent key or an empty array means the gate checks the element states only. Each entry is an object with `id` (matching `[a-z0-9]+(-[a-z0-9]+)*`, unique in the array), `path` (a string starting with `/`, the URL path with an optional query, opened under the base URL of the application) and optional `steps`, `setup` (UI-WA-28), `states` (UI-WA-27), `dialog` (UI-WA-33), `allowEmpty` (UI-WA-38) and `entities` (UI-WA-92). UI-WA-45 says what an entry without the newer keys keeps.
`steps` is an array run in order after the page loads and after `setup`; a step is `{"click": "<CSS selector>"}`, `{"press": "<key>"}`, the key written as Playwright names it (`Enter`, `Control+k`), or `{"fill": "<CSS selector>", "value": "<text>"}` (UI-WA-31). A step of any other shape, an entry with an unknown key, a duplicate `id` or both `steps` and `states` is a usage error: exit 2 with one message naming the key (UI-WEB-3).

### UI-WA-45 — A screen can be reached signed in and with typed input, and an entry with none of the new keys keeps its meaning and its finding lines
- **kind:** req
- **depends:** UI-WA-17, UI-WA-28, UI-WA-31, UI-WA-33, UI-WA-38

So a screen can be reached signed in, with `setup`, and with typed input, with `fill`. An entry with none of the three new keys keeps its meaning and its finding lines.
The keys `dialog` (UI-WA-33) and `allowEmpty` (UI-WA-38) are optional in the same way: an entry without them has the meaning and the finding lines it had.

### UI-WA-18 — The consumer gives the command that starts the application and its base URL, and the job waits until the URL answers
- **kind:** req
- **depends:** UI-WA-17, UI-WA-39, UI-WA-8, UI-WEB-33

By the pattern of `UI_WEB_STORYBOOK_BUILD` (UI-WEB-33), the variable `UI_WEB_APP_START` is the whole command that starts the application and `UI_WEB_APP_URL` its base URL (for example `http://localhost:<port>`); a consumer sets both in the project hook of the job. Neither has a default. With screens listed and either variable unset or empty, the job prints one message naming it and exits 2, before the install.
The job runs the start command in the background in the job's workspace, after the install, and polls a GET of the base URL once a second until the answer has a status from 200 to 399; the variable `UI_WEB_APP_TIMEOUT` is the limit in whole seconds (default 120). On expiry it prints `ui-web-a11y: the application did not answer at <url> within <N> s` and exits 1; when the start command ends first it prints `ui-web-a11y: the start command exited with status <n> before the application answered` and exits 1. The job stops the started process whatever the result.

### UI-WA-19 — A screen is opened at its path, its steps are run, and the whole page is scanned and walked
- **kind:** req
- **depends:** UI-WA-17, UI-WA-18, UI-WA-6, UI-WA-9, UI-WA-27, UI-WA-28, UI-WA-30, UI-WA-33, UI-WA-47, UI-WEB-28, UI-WEB-3, UI-WA-69, UI-WA-83, UI-WA-93

For each scanned screen in array order, and for each of its states (UI-WA-27) in array order, `scan` opens `<UI_WEB_APP_URL><path>` at the `viewport` size, waits for the load event and for fonts as UI-WEB-28 does, waits, with no `setup`, for the page to settle (UI-WA-47), runs the `setup` of the screen if it has one (UI-WA-28), runs the steps in order and waits for the page to settle after each. The axe scan of UI-WA-6 (see UI-WA-83) then runs on the whole document with the same tags, and the keyboard walk of UI-WA-9 has the whole page as its root and starts and ends as UI-WA-69 says, unless the state has a `dialog` (UI-WA-33).
The screen is not marked by `data-ds`, so there is no `NO-ROOT` for it. A status of 400 or more for the opened URL, a state that does not settle (UI-WA-47), a step whose selector matches no visible element within 10 s, a key press the browser rejects, or a `setup` that fails (UI-WA-30), is a finding that the screen could not be checked and never a pass.

### UI-WA-20 — A screen's findings are the lines of UI-WA-7 with `-` as the component, `screen` as the element and the screen id as the state
- **kind:** req
- **depends:** UI-WA-7, UI-WA-19, UI-WA-30, UI-WA-32, UI-WA-33, UI-WA-35, UI-WA-36, UI-WA-37, UI-WA-41, UI-WA-48

An axe or keyboard finding of a screen is `AXE - screen <id> <rule-id> <target>`, `KEYBOARD-UNREACHABLE - screen <id> <target>`, `KEYBOARD-FOCUS-NOT-VISIBLE - screen <id> <target>` or `KEYBOARD-TRAP - screen <id> <target>`: the same fields as UI-WA-7 with the component `-`, the element `screen` (an element ID is upper case, so it cannot clash) and the state the screen id. The targets of keyboard findings are written from the `body` element.
Four more lines have the same fields: UI-WA-33, UI-WA-35, UI-WA-36, UI-WA-37.
A screen that could not be checked is a `SCREEN-FAILED` line (UI-WA-48).
The state of a line is the screen id alone for an entry without `states`; for a named state it is `<id>/<state-name>` (UI-WA-32).

### UI-WA-48 — A screen that could not be checked is a `SCREEN-FAILED` line with `status`, `settle`, `step`, `setup`, `dialog`, `open` or `frozen`
- **kind:** req
- **depends:** UI-WA-19, UI-WA-20, UI-WA-30, UI-WA-33, UI-WA-47, UI-LAY-16, UI-LAY-19

A screen that could not be checked is `SCREEN-FAILED - screen <id> status <n>`, `SCREEN-FAILED - screen <id> settle` (a state with no `setup` that did not settle, UI-WA-19), `SCREEN-FAILED - screen <id> step <i>`, the step counted from 1, `SCREEN-FAILED - screen <id> setup` (UI-WA-30), `SCREEN-FAILED - screen <id> dialog` (UI-WA-33) or `SCREEN-FAILED - screen <id> open` (a screen state that did not open twice, UI-LAY-16) or `SCREEN-FAILED - screen <id> frozen` (a screen state that froze twice, UI-LAY-19). The lines are sorted with all others and the exit is 1. The state of a line is written as UI-WA-20 says.

### UI-WA-21 — A merge request run selects the listed screens its changes can reach, and a push and a release run select every listed screen
- **kind:** req
- **depends:** UI-WA-3, UI-WA-4, UI-WA-5, UI-WA-17, UI-WA-19, UI-WA-39, UI-WA-41, UI-WA-93, UI-WA-94, UI-WEB-31, UI-WA-97, UI-WA-104, UI-WA-105

`ui-web-a11y` selects on a merge request pipeline the listed screens UI-WA-93 and UI-WA-94 say, and on a push to the default branch every listed screen; `ui-web-a11y-release` selects every listed screen on each of its pipelines. Each judges them together with the elements the run selects (UI-WEB-31, UI-WA-97); the push and the release run scan all of them (UI-WA-104).
So a merge request that touches no element still judges the screens it selects, and installs and starts the application when one has no usable kept result (UI-WA-105); a consumer who wants less lists fewer screens.
With route coverage on (UI-WA-39), the route check of UI-WA-41 runs on every run of both jobs, since it does not depend on the change.

### UI-WA-23 — Both a11y jobs run the Playwright version preflight first, before the self-test and the scan
- **kind:** req
- **depends:** UI-WA-5, UI-WA-13, UI-WEB-49, UI-WEB-50

`ui-web-a11y` and `ui-web-a11y-release` run Playwright on the image of `UI_WEB_IMAGE`, so each begins with the preflight of UI-WEB-49, before the fetch, `select`, the install, the Storybook build, the start of the application, the self-test and the scan.
A version mismatch or an unreadable image tag fails the job with the same lines and the same exit code as UI-WEB-50, with nothing fetched, installed or built.

### UI-WA-22 — The self-test also checks a broken screen, a clean screen, a screen that cannot be checked, and the `fill` step and the `setup` script
- **kind:** req
- **depends:** UI-WA-12, UI-WA-19, UI-WA-20, UI-WA-28, UI-WA-30, UI-WA-31, UI-WA-34

The layer holds, as text in the same module as the fixtures of UI-WA-12, pages that the self-test writes to a scratch directory and serves over HTTP from a static server of its own, with no start command and no consumer config. It opens them as screens with `scan`'s own screen code: a broken screen, whose one `click` step shows a button with no accessible name; a clean screen; and a screen whose step selector matches nothing. Three more: one whose `fill` step shows such a button, one whose `setup` script does, and one whose `setup` script throws.
The expected findings are fixed in the self-test: `AXE` with rule `button-name` for the broken, `fill` and `setup` screens, `SCREEN-FAILED` with `step 1` for the third, `SCREEN-FAILED` with `setup` for the throwing one, and none for the clean one. The self-test passes only when the screens give exactly these together with the results of UI-WA-12 and UI-WA-34, and runs whenever the job scans anything, screens included.

### UI-WA-24 — The browser of the gate reaches only the origin of the application and local pages, and records every request it aborts
- **kind:** req
- **depends:** UI-WA-5, UI-WA-18, UI-WA-19, UI-WEB-28

In every page the gate opens, a story or a screen, a request is allowed when its URL is on the origin of `UI_WEB_APP_URL` (scheme, host and port, whatever the host, `localhost` included), on `127.0.0.1`, or uses the scheme `file:`, `data:`, `blob:` or `about:`. Every other request is aborted, so the verdict does not depend on a network the job does not control (UI-WEB-28).
Each aborted request is recorded in the artifact `ui-web-a11y/` (UI-WA-5) as its URL and the state it was made for, the element ID and state of a story or `screen` and the screen id, and is never dropped silently; it is no finding by itself. What the application would show with the content of that request is not checked.

### UI-WA-26 — Each state whose keyboard walk is cut off at the cap is recorded in `walk-cut-off.txt` of the artifact
- **kind:** req
- **depends:** UI-WA-5, UI-WA-11, UI-WA-24

A walk cut off at the 200 presses (UI-WA-11) is no finding, but it is never silent: the scan writes the file `walk-cut-off.txt` in the artifact directory `ui-web-a11y/`, one line per such state, `<element> <state> <N>`, with `screen` as the element and the screen id as the state for a screen (as in UI-WA-24), and N the number of elements the walk reached. The file is not written when no walk is cut off.
So a reader of the artifact sees which states were only partly walked.

### UI-WA-25 — The fixture pages of the self-test are text in a tooling module, written to a scratch directory for each run
- **kind:** req
- **depends:** UI-WA-12, UI-WA-22, UI-RNA-4

The pages of the self-test (UI-WA-12, UI-WA-22) are held as text in the module `ui-a11y-fixtures.cjs` of `stack/ui/tooling`, which the React Native gate shares (UI-RNA-4), and the self-test writes them to a scratch directory for the run. The module takes the attribute that tags the root element from the layer's profile, `data-ds` here. The layer ships no `.html` file for them, because the bootstrap stamps a vendored `.html` file with a comment line and a fixture must reach the consumer byte for byte.

### UI-WA-27 — A screen may list named states, each checked in a fresh browser context
- **kind:** req
- **depends:** UI-WA-17, UI-WA-19, UI-WA-32, UI-WEB-3

`states` is a non-empty array of objects `{"name": "<slug>", "steps": [...], "path": "<path>"}`. `name` is required, matches `[a-z0-9]+(-[a-z0-9]+)*` and is unique within the screen; `steps` is optional, as in UI-WA-17; `path` is optional and replaces the `path` of the screen for that state only, by the same rule (it starts with `/`).
An empty array, a state with an unknown key or a bad name, a duplicate name, or a screen with both `steps` and `states` is a usage error: exit 2 with one message naming the key (UI-WEB-3); the two are never merged.
Each state is opened as UI-WA-19 says, in a fresh browser context of its own, so no cookie, web storage or service worker passes between states or screens, and the verdict does not depend on the order of `screens`. Its findings carry the state in the screen id (UI-WA-32).
An entry without `states` is one unnamed state, and has the meaning and the finding lines it had before `states` existed.

### UI-WA-28 — The `setup` of a screen is a script of the consumer, run in the page after the load and before the steps of every state
- **kind:** req
- **depends:** UI-WA-17, UI-WA-19, UI-WA-24, UI-WA-29, UI-WA-30, UI-ROOT-1

`setup` is a string: the path of a JavaScript file the consumer owns, relative to the application root (UI-ROOT-1). It applies to every state of the screen, the unnamed one included.
For each state the gate opens `<UI_WEB_APP_URL><path>` and waits for the load as UI-WA-19 says, then evaluates the text of the file in the page as the body of an async function that receives one argument, `{screen, state, path}`, and waits for it to settle for at most 30 s; the steps run after that. `screen` is the screen id, `state` the name of the state, `null` for the unnamed state of an entry without `states`, and `path` the path opened for the state.
The script may sign a user in through the application's own test seam and navigate inside the application without a reload. It runs under the request rule of UI-WA-24, like the page. The validation of the path is UI-WA-29 and the failure of the script, a script that does not settle in 30 s included, UI-WA-30.

### UI-WA-29 — The `setup` path is validated when the config is read: relative, normalised, inside the application root, existing and readable
- **kind:** req
- **depends:** UI-WA-28, UI-WEB-3, UI-ROOT-1

The path in `setup` must be relative, equal to its own normalised form, inside the application root (UI-ROOT-1), with no `..` segment, and name a file that exists and is readable. The check is made when the config is read, because the path comes from a file the gate does not control.
An absolute path, a path with a `..` segment or one that leaves the application root, a missing or unreadable file, or a `setup` that is not a non-empty string is a usage error: exit 2 with one message naming the key (UI-WEB-3), before any browser starts.

### UI-WA-30 — A `setup` script that throws, is rejected or does not settle in 30 s is a finding `SCREEN-FAILED` with `setup`, never a pass
- **kind:** req
- **depends:** UI-WA-19, UI-WA-20, UI-WA-28, UI-WA-32

A throw in the script, or a promise it returns that is rejected, or a script that has not settled 30 s after it was started, makes the state a screen that could not be checked: `SCREEN-FAILED - screen <id> setup`, with the state written as UI-WA-32 says. The steps of that state are not run and its page is not scanned.
The line is sorted with all others and the exit is 1. The other states and screens are still checked. A script that never settles is therefore the same line as a throw, never a hang of the scan until the job timeout.

### UI-WA-31 — The `fill` step types a value into a visible field the way Playwright's `fill` does
- **kind:** req
- **depends:** UI-WA-17, UI-WA-19, UI-WA-20

A `fill` step is exactly `{"fill": "<CSS selector>", "value": "<text>"}`: both keys are present, `fill` is a non-empty string and `value` a string that may be empty. Any other key, or a missing key, is a step of another shape and a usage error (UI-WA-17).
Like `click`, it waits up to 10 s for a visible element that matches the selector, and then sets the value as Playwright's `fill` does. A selector that matches no visible element in time is `SCREEN-FAILED - screen <id> step <i>` (UI-WA-20).

### UI-WA-32 — A finding of a named state writes `<screen-id>/<state-name>` wherever a screen id stands
- **kind:** req
- **depends:** UI-WA-20, UI-WA-24, UI-WA-26, UI-WA-27, UI-WA-33, UI-WA-35, UI-WA-36, UI-WA-37

For a state of `states`, every line that carries the screen id carries `<screen-id>/<state-name>` instead: `AXE - screen login/error <rule-id> <target>`, the three keyboard lines, `KEYBOARD-EMPTY - screen login/error` and the three dialog lines of UI-WA-33, UI-WA-35 and UI-WA-36, `SCREEN-FAILED - screen login/error status <n>`, `SCREEN-FAILED - screen login/error settle`, `SCREEN-FAILED - screen login/error step <i>`, `SCREEN-FAILED - screen login/error setup`, the lines of `blocked-requests.txt` (UI-WA-24) and the lines of `walk-cut-off.txt` (UI-WA-26).
The raw axe result of a screen without `states` is the file `axe/screens/<id>.json` in the artifact directory (`ui-web-a11y/`); that of a named state is `axe/screens/<id>/<state-name>.json`. A state that could not be checked has no such file.
The unnamed state of an entry without `states` is written as the bare screen id, so every line of such an entry is exactly what it was before `states` existed.

### UI-WA-33 — A screen state may name a `dialog`, a non-empty CSS selector that roots the keyboard walk in a modal dialog
- **kind:** req
- **depends:** UI-WA-17, UI-WA-19, UI-WA-20, UI-WA-27, UI-WA-35, UI-WA-36, UI-WA-37, UI-WEB-3

`dialog` is an optional key of a `screens` entry besides those of UI-WA-17: a non-empty CSS selector on an object of `states` or on an entry without `states` (its one unnamed state). A value that is not a non-empty string, or the key on an entry that also has `states`, is a usage error: exit 2 with one message naming the key (UI-WEB-3).
After the `setup` and the steps (UI-WA-19, UI-WA-20) the gate waits up to 10 s for a visible element that matches the selector; the first one is the dialog element. When none appears the state gets `DIALOG-MISSING - screen <id> <selector>`, the selector as in the config. A selector the browser rejects, or any browser failure while the dialog is looked for, is `SCREEN-FAILED - screen <id> dialog` instead, as for an invalid step selector; the page is not scanned.
Neither passes: both skip the walk and the Escape check (UI-WA-35, UI-WA-36), so there is no keyboard line, `KEYBOARD-EMPTY` (UI-WA-37) included. After `DIALOG-MISSING` the axe scan still runs.

### UI-WA-34 — The self-test also checks ten screens of the dialog checks and the empty walk, with exactly the expected findings
- **kind:** req
- **depends:** UI-WA-22, UI-WA-25, UI-WA-33, UI-WA-35, UI-WA-36, UI-WA-37, UI-WA-38

The layer holds, as text in the module of UI-WA-25, seven more pages that the self-test serves and opens as ten screens as UI-WA-22 says (the page of the correct modal also serves the two selector screens, and the empty page the `allowEmpty` one), each screen with its own state, and the expected findings are fixed in the self-test. A correct modal dialog gives none. A dialog that lets focus leave it, and one that opens without moving focus into it, give one `DIALOG-FOCUS-ESCAPED` each. A dialog Escape does not close gives `DIALOG-ESCAPE-NOT-CLOSED`; a `dialog` selector matching nothing gives `DIALOG-MISSING`, and one the browser rejects `SCREEN-FAILED` with `dialog`.
A dialog whose start element has no focus ring gives `KEYBOARD-FOCUS-NOT-VISIBLE`; a dialog with no interactive element and focus on a container, and a screen with no interactive element, give `KEYBOARD-EMPTY` each; that screen with `allowEmpty: true` gives none. No other line may appear for these screens.

### UI-WA-35 — With a `dialog` the keyboard walk is rooted in the dialog element: cycling inside it is its end
- **kind:** req
- **depends:** UI-WA-6, UI-WA-9, UI-WA-10, UI-WA-11, UI-WA-26, UI-WA-33, UI-WA-36, UI-WA-73, UI-WA-81

The root element of the walk of UI-WA-9 is the dialog element and not the page; the axe scan (UI-WA-6) still covers the whole document. The walk starts from the element focused after the steps, not from the document start, since opening a dialog moves focus into it; it counts its presses as UI-WA-9 says and ends when Tab lands on an element of the dialog already visited in this walk (UI-WA-73, UI-WA-81 excepted), which is the expected end of a modal and never a `KEYBOARD-TRAP` (UI-WA-11), or after 200 presses (UI-WA-26).
The interactive elements of UI-WA-9 are those inside the dialog element only, so an element outside it is never a `KEYBOARD-UNREACHABLE` candidate (UI-WA-10). `KEYBOARD-UNREACHABLE` and `KEYBOARD-FOCUS-NOT-VISIBLE` inside the dialog are judged as UI-WA-10 says.
The element focused at the start (by the application, not by Tab) counts as visited; its focus is judged for visibility only when Tab lands on it again and it is interactive, since script focus may show no ring.

### UI-WA-36 — Focus outside the dialog is `DIALOG-FOCUS-ESCAPED`, and a dialog still visible after one Escape press is `DIALOG-ESCAPE-NOT-CLOSED`
- **kind:** req
- **depends:** UI-WA-10, UI-WA-19, UI-WA-20, UI-WA-35, UI-WA-75, UI-WA-86

When the focused element at the start of the walk of UI-WA-35, or the element a Tab press lands on, is outside the dialog element, `body` included (nothing focused; UI-WA-75 excepted), the walk ends and the state gets `DIALOG-FOCUS-ESCAPED - screen <id> <target>`, once per state, the target being the path from `body` to that element, written as in UI-WA-10. The rest of the dialog walk is skipped; the Escape check below still runs.
After the walk of UI-WA-35, whatever ended it, the gate presses Escape once (after UI-WA-86) and waits for the page to settle as UI-WA-19 does. When the dialog element is still visible, the state gets `DIALOG-ESCAPE-NOT-CLOSED - screen <id> <target>`, the target being the path from `body` to the dialog element, written as in UI-WA-10. A dialog element that is detached or hidden is closed.

### UI-WA-37 — A screen state whose walk reaches no element and whose root holds no interactive element is the finding `KEYBOARD-EMPTY`
- **kind:** req
- **depends:** UI-WA-2, UI-WA-9, UI-WA-10, UI-WA-19, UI-WA-20, UI-WA-26, UI-WA-30, UI-WA-33, UI-WA-35, UI-WA-38, UI-WA-87

The finding is `KEYBOARD-EMPTY - screen <id>`, with no target, once per state, and is sorted with all others (UI-WA-20). It is given (UI-WA-87 excepted) when the walk of UI-WA-9 reaches no element and the root element holds no interactive element as UI-WA-9 defines them: the whole document, or the dialog element of a `dialog` (UI-WA-35). A root with an interactive element the walk does not reach is `KEYBOARD-UNREACHABLE` (UI-WA-10) and not empty.
The element a dialog walk starts on (UI-WA-35) is not an element the walk reached: a dialog with no interactive element is empty even when a container holds focus, and one whose only interactive element holds focus is not.
It is given for the states of `screens` only, never for a story state (UI-WA-2), whose element may have no tab stop by design. A state that could not be checked (UI-WA-19, UI-WA-30) or whose `dialog` is missing (UI-WA-33) is not walked and so not empty. `allowEmpty: true` (UI-WA-38) turns the finding off.

### UI-WA-38 — The boolean `allowEmpty` on a screen state turns off `KEYBOARD-EMPTY`; any other value is a usage error
- **kind:** req
- **depends:** UI-WA-17, UI-WA-27, UI-WA-37, UI-WEB-3

`allowEmpty` is optional, on an object of `states` or on an entry without `states`, where it means the one unnamed state. `true` makes the state give no `KEYBOARD-EMPTY` (UI-WA-37); `false` is the default and has the same meaning as an absent key.
A value that is not a boolean, or the key on an entry that also has `states`, is a usage error: exit 2 with one message naming the key (UI-WEB-3), before any browser starts. The key has no effect on any other finding of the state.

### UI-WA-39 — The consumer may give a command that prints the routes of the application, and the variable `UI_WEB_ROUTES` turns route coverage on
- **kind:** req
- **depends:** UI-WA-8, UI-WA-17, UI-WA-18, UI-WA-42, UI-WA-43, UI-WEB-33

By the pattern of `UI_WEB_APP_START` (UI-WA-18), the variable `UI_WEB_ROUTES` is the whole shell command that prints the routes of the application; a consumer sets it in the project hook of each of the two a11y jobs. It has no default. The job runs it in the job's workspace after the install and before the start of the application.
The standard output is the route list: one route per line, each starting with `/`; blank lines are ignored and any other line is malformed (UI-WA-42). The gate parses no router configuration of any framework: the command owns the list, including which routes are exempt, and a route it does not print is not checked.
With the variable set and not empty, route coverage is on; unset or empty, it is off (UI-WA-43).

### UI-WA-40 — A route matches a screen path or a state path when their segments are equal one to one, with `:name` matching any one non-empty segment
- **kind:** req
- **depends:** UI-WA-17, UI-WA-27, UI-WA-39

A path and a route are split at `/` into segments. Before the split the query string (from the first `?`) is removed from both and a trailing `/` is dropped, so `/hero/` equals `/hero` and `/` has no segments. They match when they have the same number of segments and each pair is equal; a route segment of the form `:name` equals any one non-empty segment of the path, so the route `/hero/:id` matches `/hero/42` and `/hero/42/` but not `/hero` or `/hero/42/edit`. No other wildcard exists, and the match is case-sensitive.
The paths matched are the `path` of every screen without `states` and, for every state of `states`, the effective path of the state: its own `path` (UI-WA-27) or, when it has none, the `path` of the screen. A screen whose states all have a `path` of their own does not match through its own `path`.

### UI-WA-41 — A route that no screen or state matches is `ROUTE-NOT-COVERED`, and a screen or state path that no route matches is `SCREEN-NO-ROUTE`
- **kind:** req
- **depends:** UI-WA-7, UI-WA-20, UI-WA-32, UI-WA-39, UI-WA-40

With route coverage on, each distinct printed route (UI-WA-39) that matches no path (UI-WA-40) is the finding `ROUTE-NOT-COVERED <route>`, the route as printed. Each screen without `states` and each state whose effective path matches no printed route is `SCREEN-NO-ROUTE - screen <id>[/<state-name>] <path>`: the state written as UI-WA-32 says, the path as the config gives it, with its query if any.
The lines are sorted with all others by UI-WA-7 and the exit is 1. The check needs no browser and no started application, and its findings do not depend on whether a screen could be opened.

### UI-WA-42 — A routes command that fails, prints no route or prints a malformed line fails the job, never a pass
- **kind:** req
- **depends:** UI-WA-8, UI-WA-39, UI-WA-41

With route coverage on, the job exits 1, as for a failed run (UI-WA-8), with one message line to standard error, no OK line and no route finding, when the command exits with a status other than 0 (`ui-web-a11y: the routes command exited with status <n>`), when it prints no route, a blank output included (`ui-web-a11y: the routes command printed no route`), or when it prints a line that is neither blank nor starting with `/` (`ui-web-a11y: the routes command printed a line that is not a route: <line>`).
The message comes before the application is started and before the scan. The variable has no config key, so it has no usage error of the exit 2 kind; a bad config keeps its exit 2.

### UI-WA-43 — With the variable unset or empty route coverage is off, and the job says so in one output line and in a file of the artifact
- **kind:** req
- **depends:** UI-WA-5, UI-WA-39, UI-WA-4

In a run that passes the early exit of UI-WA-4, with `UI_WEB_ROUTES` unset or empty, the job prints the line `ui-web-a11y: route coverage off (UI_WEB_ROUTES is unset or empty)` and writes the file `route-coverage.txt` in the artifact directory `ui-web-a11y/` (UI-WA-5) with the one line `off: UI_WEB_ROUTES is unset or empty`. The file is not written when coverage is on.
Nothing else changes for a consumer who leaves the variable unset: no route is run, no route finding exists, and the run is what it was before route coverage existed. The early green exit prints its own line only, because that run checks nothing.

### UI-WA-44 — With route coverage on and no screen listed, every route is `ROUTE-NOT-COVERED`, and the early green exit is not taken
- **kind:** req
- **depends:** UI-WA-4, UI-WA-5, UI-WA-17, UI-WA-18, UI-WA-39, UI-WA-41

With route coverage on, the job does not end at UI-WA-4 although `select` finds no element and `screens` is empty: it installs, runs the routes command (UI-WA-39) and applies UI-WA-41, so every printed route is `ROUTE-NOT-COVERED` and the exit is 1. This is intended, since an application with routes and no listed screen has every route unchecked.
The set of such a run counts as non-empty for the install (UI-WA-5), while the rules for the Storybook build (only with elements) and for the start of the application (only with screens) are unchanged.
`UI_WEB_ROUTES` needs neither `UI_WEB_APP_START` nor `UI_WEB_APP_URL` (UI-WA-18): their exit 2 for an unset variable applies only with screens listed.

### UI-WA-46 — The scan takes `--release`, and without it a missing story of a component declaring an older version of the element is a non-failing DEBT-MISSING-STORY line
- **kind:** req
- **depends:** UI-WA-3, UI-WA-7, UI-WEB-34, UI-WEB-61, UI-WEB-63

`scan` prints the `MISSING-STORY` of UI-WA-7 as the `DEBT-MISSING-STORY <component> <ID>@<declared> <state>, current version is <current>` line of UI-WEB-61 when the run is without the flag `--release` and the component declares the element at an older plain-integer version. The line is not a finding for the exit status, so a run with only such lines prints the OK line of UI-WA-7 and exits 0. The cases that stay failing (UI-WEB-63) are the same as for the screenshot compare.
With `--release` the line stays a failing `MISSING-STORY`. Only the job `ui-web-a11y-release` passes `--release` and the merge request job `ui-web-a11y` never does (UI-WA-3): the flag is the only way a run learns it is a release run, never an environment variable (UI-WEB-34).
`--release` is accepted by `scan` only: `self-test` and `check-routes` exit 2 on it, a usage error as for any unknown option.

### UI-WA-53 — `scan` checks the stories and the states of the listed screens with up to `UI_RENDER_WORKERS` pages of one browser, a new browser after a context that did not close, and its findings, files and exit code are those of the serial run
- **kind:** req
- **depends:** UI-WA-19, UI-WA-27, UI-WA-54, UI-LAY-8, UI-LAY-10, UI-RNA-55, UI-WA-93, UI-WA-102

The shared core of the accessibility run (`ui-a11y-core.cjs`, run by `ui-web-a11y.cjs` and, for React Native, by `ui-rn-a11y.cjs`, UI-RNA-55) does the browser work of `scan` with up to `UI_RENDER_WORKERS` pages (UI-LAY-8) of one browser: the opening and the check of each story of the components of the selected elements, and the check of each state of each listed screen the run scans (UI-WA-27, UI-WA-93). After a context that did not close (UI-WA-102) the next screen gets a new browser. With the value 1 the run is the serial one.
A story is opened and checked on the page of one worker, one story at a time on that page, as the one page of the serial run did. Each state of a screen is still opened in a fresh browser context of its own, closed after the state is scanned (UI-WA-27), so no cookie, web storage or service worker passes between states or screens and the verdict of a state never depends on which state ran beside it or before it.
### UI-WA-54 — The findings, the files and the exit code of `scan` are the same for every `UI_RENDER_WORKERS`
- **kind:** req
- **depends:** UI-WA-7, UI-WA-24, UI-WA-26, UI-WA-32, UI-WA-47, UI-WA-53, UI-LAY-9

The findings are printed as the serial run printed them, unique and sorted by line text in byte order (UI-WA-7), whatever order the pages finished in; the count of states in the OK line is the same. The files of the artifact, the raw result of each state, `blocked-requests.txt` (every aborted request with the state it was made for, sorted) and the cut-off file, have the same names and bytes for every legal value, and the exit code is the same.
The settle waits, the bound of 10 s of UI-WA-47, the step and setup bounds and the bound of a story are unchanged and apply to each page on its own. The `self-test` runs its fixtures as before and does not use the count.
