### UI-WA-1 — The web accessibility gate is a blocking CI check of the keyboard and focus rules and of the axe rules of WCAG 2.2 AA
- **kind:** info
- **depends:** UI-A11Y-2, UI-A11Y-3, UI-A11Y-4, UI-WEB-1, UI-WEB-33, UI-WEB-34

The layer ships a gate that checks, in a real browser, the part of the bar of UI-A11Y-2 that a machine can judge: the rules of axe-core tagged WCAG 2.2 level AA, and a keyboard walk for reachability, visible focus and no focus trap (UI-A11Y-3, UI-A11Y-4).
The gate is the web platform's own terms for those rules, as `stack/ui/accessibility.md#scope` leaves the mechanics to the platform layers. It follows the model of the screenshot jobs (UI-WEB-33, UI-WEB-34) wherever it can, and each fact says so where it does.

### UI-WA-2 — The states checked are the state stories of the elements of the run, as the screenshot jobs enumerate them
- **kind:** req
- **depends:** UI-WA-1, UI-WA-17, UI-WEB-18, UI-WEB-29, UI-WEB-31, UI-WEB-27

The gate always checks, for each element of the run and each state of its current spec, the story with that `ds` and `state` (UI-WEB-18) of each component that declares the element, in the built Storybook, as UI-WEB-29 pairs them. The elements of the run are those of `select` (UI-WEB-31).
A state is checked whether or not it has a baseline, because the check judges the story and not its pixels. The Designer's sample files are not checked: the gate judges the product. A screen of the application is checked besides the element states only when the consumer lists it (UI-WA-17).

### UI-WA-3 — The job `ui-web-a11y` runs on merge request pipelines and `ui-web-a11y-release` on the release checkpoints, both blocking
- **kind:** req
- **depends:** UI-WA-2, UI-WEB-23, UI-WEB-31, UI-WEB-32, UI-WEB-33, UI-WEB-34

`.claude/stack/ui-web/ci/ui-web-a11y.yml` defines `ui-web-a11y`, with a `rules:` entry for merge-request-event pipelines only, and `ui-web-a11y-release`, on a push to the release branch (`chore/release-v<X.Y.Z>`) and on the release tag (`v<X.Y.Z>`), never on a merge request or a task branch. Both are in the `verify` stage; `ui-web-a11y` is `interruptible`, the release one is not. Neither has `allow_failure`, so both block, and a finding of the release run is a defect of the release (UI-WEB-34).
`ui-web-a11y` runs `select --target` with the merge request's target branch and the release job runs `select --full`, as UI-WEB-31 says. Each job extends the hook `.<job>-project` (UI-WEB-23).

### UI-WA-4 — A run with no element and no listed screen ends green at once, before the install, the Storybook build and the browser
- **kind:** req
- **depends:** UI-WA-3, UI-WA-17, UI-WEB-32, UI-WEB-36

When `select` prints the single line `ui-web-screenshots: skipped (no affected element)` (UI-WEB-32) and the `screens` list is empty (UI-WA-17), the job prints `ui-web-a11y: skipped (no affected element)` and exits 0 before it installs, builds Storybook, runs the self-test or starts a browser.
The job runs the `select` of `ui-web-screenshots.cjs` itself, so the set of a merge request is the one the screenshot job gets, with the refusals of UI-WEB-36.

### UI-WA-5 — The job installs, self-tests, scans, and publishes `ui-web-a11y/` whether it passes or fails
- **kind:** req
- **depends:** UI-WA-3, UI-WA-4, UI-WA-7, UI-WA-12, UI-WA-14, UI-WEB-35, UI-WEB-42, UI-WEB-43, UI-WEB-44, UI-WEB-45

With a non-empty set of elements or of screens the job, in order: installs the consumer's dependencies and then the pinned tools (UI-WA-14) by the rules of UI-WEB-42..45, with the same variable `UI_WEB_INSTALL`; builds Storybook with the command of `UI_WEB_STORYBOOK_BUILD`, only when the set of elements is not empty; starts the application, only when screens are listed; runs the self-test (UI-WA-12); runs the scan (UI-WA-7); stops the application.
The image is the variable `UI_WEB_IMAGE`, with the default of UI-WEB-35; a consumer who changes it sets it in the hook of each of the two a11y jobs, as the screenshot jobs have theirs. The job publishes the directory `ui-web-a11y/` as an artifact with `when: always`: the element list and, per checked state, the raw result of axe as JSON.

### UI-WA-6 — The axe scan covers the root element of the story with the rules tagged WCAG 2.2 A and AA, and every violation node is a finding
- **kind:** req
- **depends:** UI-WA-2, UI-WEB-27, UI-WEB-28, UI-A11Y-2

The page of the story is rendered as in UI-WEB-28 (deterministic, pseudo-locale off, at the `viewport` size). axe-core runs on the first element tagged with the element ID (UI-WEB-27), with exactly the rule tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa`. Best-practice and experimental rules are not run.
Every node of every violation is a finding, with no allowlist and no severity threshold: any violation fails. Results that axe reports as `incomplete` (it cannot decide) are no finding and are kept in the artifact JSON only.

### UI-WA-7 — Findings are printed one per line, sorted in byte order, with exit 1; a clean run prints one OK line
- **kind:** req
- **depends:** UI-WA-6, UI-WEB-30

The command is `node .claude/stack/ui-web/tooling/ui-web-a11y.cjs scan --elements <file> --out <dir> [--storybook <dir>]` (default `storybook-static`), the file being the element list of `select`. The finding lines are, each with the fields separated by one space:
- `AXE <component> <ID> <state> <rule-id> <target>`: `rule-id` is axe's rule id, `target` the entries of axe's target joined with ` >> `;
- `KEYBOARD-UNREACHABLE <component> <ID> <state> <target>`, `KEYBOARD-FOCUS-NOT-VISIBLE <component> <ID> <state> <target>` and `KEYBOARD-TRAP <component> <ID> <state> <target>`, as the keyboard walk defines them;
- `MISSING-STORY <component> <ID> <state>` and `NO-ROOT <file> <ID> <state>`, exactly as UI-WEB-30 prints them.
`component` is named as UI-WEB-30 names it. All lines are sorted by line text in byte order. With none, the output is `ui-web-a11y: OK (<N> states)`, N being the number of stories and screens checked, and exit 0.

### UI-WA-8 — The exit codes are 0 clean, 1 findings or a failed run, 2 a usage error or a bad config
- **kind:** req
- **depends:** UI-WA-7, UI-WEB-3, UI-WEB-30

`scan` and `self-test` exit 0 when clean, and 1 when there is at least one finding, when the browser cannot start, when a story fails to render, or when the built Storybook has no readable `index.json`; the last three print one message line to standard error and no OK line. They exit 2 on a usage error or a bad config (UI-WEB-3), including an `--out` inside the `baselines` directory.
The job passes the exit status through, so a status other than 0 turns it red. Neither command has an option or reads a variable that skips a check or substitutes a stub browser.

### UI-WA-9 — The keyboard walk presses Tab from the start of the page and judges each element focus lands on
- **kind:** req
- **depends:** UI-WA-2, UI-WA-6, UI-WA-7, UI-A11Y-3, UI-A11Y-4

The walk starts with focus at the document start, presses Tab, and after each press records the active element. It ends when focus is on `body` or outside the root element of UI-WA-6, or after 200 presses. The interactive elements are those inside the root that are rendered and not `disabled`, not `aria-disabled="true"`, not `inert` and without `tabindex="-1"`, and that are a link with `href`, `button`, `input` other than `type="hidden"`, `select`, `textarea`, `summary`, an element with `tabindex` or `contenteditable`, or one with an ARIA role of an interactive widget (`button`, `link`, `checkbox`, `radio`, `switch`, `tab`, `menuitem`, `menuitemcheckbox`, `menuitemradio`, `option`, `textbox`, `searchbox`, `combobox`, `slider`, `spinbutton`, `treeitem`).
A radio button counts as reached when any radio button of its group is.

### UI-WA-10 — An interactive element the walk never reaches, or reaches without a visible focus, is a finding
- **kind:** req
- **depends:** UI-WA-9, UI-WA-11, UI-WEB-28, UI-A11Y-3, UI-A11Y-4

`KEYBOARD-UNREACHABLE` names each interactive element of UI-WA-9 on which focus never landed during a walk that was not cut off at its cap of presses (UI-WA-11). `KEYBOARD-FOCUS-NOT-VISIBLE` names each element on which focus landed and whose rendering did not change: the page region of the element's box extended by 8 CSS px is captured with the element focused and again after focus is removed, and equal pixels mean no visible focus. The render is deterministic (UI-WEB-28), so the same sources give the same verdict.
The `target` of the keyboard findings is the path from the root element to the element, each step `tag:nth-child(<n>)` or `tag#<id>` when the element has an id, joined with ` > `.

### UI-WA-11 — A focus that cannot be left is a `KEYBOARD-TRAP`, naming the element holding focus
- **kind:** req
- **depends:** UI-WA-9, UI-A11Y-3

Focus is trapped when, inside the root element, a Tab press lands on an element already visited in this walk before focus has left the root. Before the finding, the walk presses Escape once and then Tab once more: if focus then lands on `body`, outside the root, or on an element not yet visited, there is no trap, so a dialog that closes on Escape is not one.
`KEYBOARD-TRAP` names the element that held focus when the walk gave up, once per state.
When the 200 presses of UI-WA-9 are used up and every press landed on a new element, the walk is cut off and not trapped: it is no finding, since a large legitimate page cannot clear it, and no `KEYBOARD-UNREACHABLE` is reported for the state, because the elements after the cap were not walked.

### UI-WA-12 — A self-test runs the same checks on a broken and a clean fixture and fails unless the findings are exactly the expected ones
- **kind:** req
- **depends:** UI-WA-6, UI-WA-9, UI-WA-10, UI-WA-11, UI-WA-7

`node .claude/stack/ui-web/tooling/ui-web-a11y.cjs self-test` opens two HTML pages from `file://`, with the page checks of `scan` and no Storybook. The broken fixture holds an image without a text alternative, an element with the role `button` and no `tabindex`, a focusable element whose focus style is removed, and a pair of controls that traps Tab and ignores Escape.
The expected findings are fixed in the self-test: `AXE` with rule `image-alt`, one `KEYBOARD-UNREACHABLE`, one `KEYBOARD-FOCUS-NOT-VISIBLE` and one `KEYBOARD-TRAP`. The self-test passes only when the broken fixture gives exactly these (a fixture rule other than the expected one fails it) and the clean fixture, which holds at least two interactive elements the walk reaches, gives none. It prints `ui-web-a11y: self-test OK` and exits 0, otherwise it prints the difference and exits 1.

### UI-WA-13 — The job runs the self-test before the scan, on every run with a non-empty set, so a harness that passes everything turns the job red
- **kind:** req
- **depends:** UI-WA-5, UI-WA-8, UI-WA-12

The job runs `self-test` in the CI image with the pinned tools, after the Storybook build and before `scan`, and ends there with its exit status when it is not 0: no scan result is then trusted. The self-test is not part of the element set and is not skipped by an environment variable (UI-WA-8).
So a browser, an axe or a walk that silently finds nothing is caught in the same image and run that would have passed a consumer's states.

### UI-WA-14 — `@axe-core/playwright` and `axe-core` are pinned in the README table and installed by the job
- **kind:** req
- **depends:** UI-WEB-22, UI-WEB-23, UI-WEB-44

The README table of UI-WEB-22 has the rows `@axe-core/playwright` and `axe-core`, each with one exact version, the same as `@axe-core/playwright` requires. The job installs `@axe-core/playwright@<version>` and `axe-core@<version>` of the table with the package manager chosen by the lockfile, in the same command as `playwright` and `storybook` (UI-WEB-44), so a consumer's `package.json` need not list them.
The job script reads no other copy of those versions than the table's, and a test keeps the script and the fragment equal to the table (UI-WEB-22).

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

### UI-WA-17 — The `screens` key of `.claude/ui-web.json` lists application screens, each with an id, a path and optional steps
- **kind:** req
- **depends:** UI-WA-1, UI-WEB-3

`screens` is an array, empty by default; an absent key or an empty array means the gate checks the element states only. Each entry is an object with `id` (matching `[a-z0-9]+(-[a-z0-9]+)*`, unique in the array), `path` (a string starting with `/`, the URL path with an optional query, opened under the base URL of the application) and optional `steps`.
`steps` is an array run in order after the page loads; a step is `{"click": "<CSS selector>"}` or `{"press": "<key>"}`, the key written as Playwright names it (`Enter`, `Control+k`). A step of any other shape, an entry with an unknown key or a duplicate `id` is a usage error: exit 2 with one message naming the key (UI-WEB-3). Typing text and logging in are not steps.

### UI-WA-18 — The consumer gives the command that starts the application and its base URL, and the job waits until the URL answers
- **kind:** req
- **depends:** UI-WA-17, UI-WA-8, UI-WEB-33

By the pattern of `UI_WEB_STORYBOOK_BUILD` (UI-WEB-33), the variable `UI_WEB_APP_START` is the whole command that starts the application and `UI_WEB_APP_URL` its base URL (for example `http://localhost:<port>`); a consumer sets both in the project hook of the job. Neither has a default. With screens listed and either variable unset or empty, the job prints one message naming it and exits 2, before the install.
The job runs the start command in the background in the job's workspace, after the install, and polls a GET of the base URL once a second until the answer has a status from 200 to 399; the variable `UI_WEB_APP_TIMEOUT` is the limit in whole seconds (default 120). On expiry it prints `ui-web-a11y: the application did not answer at <url> within <N> s` and exits 1; when the start command ends first it prints `ui-web-a11y: the start command exited with status <n> before the application answered` and exits 1. The job stops the started process whatever the result.

### UI-WA-19 — A screen is opened at its path, its steps are run, and the whole page is scanned and walked
- **kind:** req
- **depends:** UI-WA-17, UI-WA-18, UI-WA-6, UI-WA-9, UI-WEB-28, UI-WEB-3

For each listed screen in array order, `scan` opens `<UI_WEB_APP_URL><path>` at the `viewport` size, waits for the load event and for fonts as UI-WEB-28 does, runs the steps in order and waits for the page to settle after each. The axe scan of UI-WA-6 then runs on the whole document with the same tags, and the keyboard walk of UI-WA-9 has the whole page as its root: it ends when focus is on `body` or leaves the document.
The screen is not marked by `data-ds`, so there is no `NO-ROOT` for it. A status of 400 or more for the opened URL, a step whose selector matches no visible element within 10 s, or a key press the browser rejects, is a finding that the screen could not be checked and never a pass.

### UI-WA-20 — A screen's findings are the lines of UI-WA-7 with `-` as the component, `screen` as the element and the screen id as the state
- **kind:** req
- **depends:** UI-WA-7, UI-WA-19

An axe or keyboard finding of a screen is `AXE - screen <id> <rule-id> <target>`, `KEYBOARD-UNREACHABLE - screen <id> <target>`, `KEYBOARD-FOCUS-NOT-VISIBLE - screen <id> <target>` or `KEYBOARD-TRAP - screen <id> <target>`: the same fields as UI-WA-7 with the component `-`, the element `screen` (an element ID is upper case, so it cannot clash) and the state the screen id. The targets of keyboard findings are written from the `body` element.
A screen that could not be checked is `SCREEN-FAILED - screen <id> status <n>` or `SCREEN-FAILED - screen <id> step <i>`, the step counted from 1. The lines are sorted with all others and the exit is 1.

### UI-WA-21 — Every listed screen is checked on every run of both jobs, since the change cannot be tied to a screen
- **kind:** req
- **depends:** UI-WA-3, UI-WA-4, UI-WA-5, UI-WA-17, UI-WA-19, UI-WEB-31

The affected selection (UI-WEB-31) names components and elements, and no rule links a file of the application to a screen, so `ui-web-a11y` checks all listed screens on each merge request pipeline in which it runs, and `ui-web-a11y-release` on each of its pipelines, together with the elements each selects.
So a merge request that touches no element still installs, starts the application and scans the listed screens, which is the cost of the list; a consumer who wants less lists fewer screens.

### UI-WA-23 — Both a11y jobs run the Playwright version preflight first, before the self-test and the scan
- **kind:** req
- **depends:** UI-WA-5, UI-WA-13, UI-WEB-49, UI-WEB-50

`ui-web-a11y` and `ui-web-a11y-release` run Playwright on the image of `UI_WEB_IMAGE`, so each begins with the preflight of UI-WEB-49, before the fetch, `select`, the install, the Storybook build, the start of the application, the self-test and the scan.
A version mismatch or an unreadable image tag fails the job with the same lines and the same exit code as UI-WEB-50, with nothing fetched, installed or built.

### UI-WA-22 — The self-test also checks a broken screen, a clean screen and a screen that cannot be checked
- **kind:** req
- **depends:** UI-WA-12, UI-WA-19, UI-WA-20

The layer holds, as text in the same module as the fixtures of UI-WA-12, pages that the self-test writes to a scratch directory and serves over HTTP from a static server of its own, with no start command and no consumer config. It opens them as screens with `scan`'s own screen code: a broken screen, whose one `click` step shows a button with no accessible name; a clean screen; and a screen whose step selector matches nothing.
The expected findings are fixed in the self-test: `AXE` with rule `button-name` for the broken screen, `SCREEN-FAILED` with `step 1` for the third, and none for the clean one. The self-test passes only when the screens give exactly these together with the results of UI-WA-12, and runs whenever the job scans anything, screens included.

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
