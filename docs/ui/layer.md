### UI-LAY-1 — The `stack/ui` layer holds the stack-neutral part of the UI design process
- **kind:** info

`stack/ui` is a shared layer: it holds what does not depend on a UI platform, and a project without a user interface never receives it.
The platform layers (`stack/ui-web`, `stack/ui-react-native`) sit on top of it and hold only platform specifics, such as the kind of file that carries the style layer.

### UI-LAY-2 — The palette element format is the contract of the design system between the Designer and the Coder
- **kind:** info
- **depends:** UI-LAY-1, UI-STR-8

The Designer's palette (the design system) is a set of element specs, the passports of the base elements and the blocks; the Coder's palette is the set of framework components. Each component names the element version it implements, and the linkage check keeps the two in step.
The Designer owns the `design/` subfolder of every entity (UI-STR-8), with the passports and the stylesheets, and the global design files; the Coder owns component behaviour and everything outside `design/`. A spec never describes component logic, and a component writes no styles of its own: it uses the Designer's.

### UI-LAY-3 — The layer ships the format contract, the linkage script and the CI job at fixed paths
- **kind:** req
- **depends:** UI-LAY-1

A consumer finds the palette format contract at `.claude/stack/ui/palette.md`, the linkage script at `.claude/stack/ui/tooling/ui-linkage.cjs` and its CI job fragment at `.claude/stack/ui/ci/ui-linkage.yml`.
The script is a Node-core-only `.cjs`: no dependency to install, and it reads only the working tree (no git history, no network).

### UI-LAY-4 — The layer also ships the shared screenshot engine and browser driver that the platform layers use
- **kind:** info
- **depends:** UI-LAY-1, UI-LAY-3, UI-ENT-1, UI-SCK-1, UI-SCK-7, UI-SCK-16

`.claude/stack/ui/tooling/` holds `ui-png.cjs` (PNG reader), `ui-browser.cjs` (browser driver), `ui-screenshots-core.cjs` (the comparison engine, parameterised by the platform layer's profile), `ui-tokens-source.cjs` (reader of design token sources), `ui-files.cjs` (file helpers), `ui-entities.cjs` (the entity discovery, UI-ENT-1), `ui-composition.cjs` (the template reader, UI-SCK-1) and `ui-structure.cjs` (the structure checks, UI-SCK-7).
Apart from `ui-structure.cjs`, which the CI job `ui-structure-check` of the layer runs (UI-SCK-16), they are of no use on their own: a project with `stack/ui` and no platform layer receives them and runs none of the others. The browser dependency (Playwright) is loaded only when a screenshot command runs, so the linkage and locale scripts keep UI-LAY-3's no-dependency rule.

### UI-LAY-5 — An upgrade removes the screenshot files that `stack/ui-web` shipped before the engine moved to `stack/ui`
- **kind:** req
- **depends:** UI-LAY-4, TOOL-VEND-5

After a sync to a tag that has the engine in `stack/ui`, the consumer's `.claude/stack/ui-web/tooling/` no longer holds `ui-web-png.cjs` and `ui-web-browser.cjs`: the vendored set no longer contains them, so the prune of TOOL-VEND-5 deletes them.
A file of the consumer's own is untouched.

### UI-LAY-7 — Each of the four UI layers `stack/ui`, `stack/ui-web`, `stack/angular` and `stack/react` has a `qa` row in its index
- **kind:** req
- **depends:** UI-LAY-1, UI-IFC-15, UI-WEB-47, UI-ANG-31, UI-RCT-22

The index of each of the four layers has a row for the role `qa`, because QA verifies what these layers bind and a binding file read by no verifying role reaches no check. The rows are those of UI-IFC-15 (`interface.md`), UI-WEB-47 (`style.md`), UI-ANG-31 (`invariants.md`) and, for `stack/react`, UI-RCT-22 (`invariants.md`); besides the first, `stack/ui` has a `qa` row for `accessibility.md`. Every `qa` row has a non-empty `when` and names its file and the anchors to read.

### UI-LAY-6 — The UI layers declare in their manifests every project-owned config file their documentation tells the consumer to create
- **kind:** req
- **depends:** UI-LAY-1, UI-WEB-2, UI-RN-2, VEN-PFILE-1, VEN-PFILE-6

`stack/ui/layer.json` declares `.claude/ui-linkage.json`, `.claude/ui-affected.json`, `.claude/ui-locale.json`, `.claude/ui-design.json`, `.claude/ui-translator.json` and `.claude/ui-structure.json`; `stack/ui-web/layer.json` declares `.claude/ui-web.json`; `stack/ui-react-native/layer.json` declares `.claude/ui-react-native.json`. The two platform layers keep `ui-affected.json` with `stack/ui`, which each of them requires.
A consumer that selects a UI layer commits these files without the drift guard reporting them; one that has not selected the layer that declares a file is still told about it.

### UI-LAY-8 — The variable `UI_RENDER_WORKERS` sets how many pages the layer's browser work uses at once; the default is 4, and 1 is the serial behaviour
- **kind:** req
- **depends:** UI-LAY-4, UI-LAY-9, UI-LAY-10, UI-LAY-11, UI-BRD-60, UI-WEB-132, UI-WA-53, UI-RN-72, UI-RNA-55, CI-FP-4

One variable serves every job of the layers that opens stories or screens in the browser, web and React Native alike: `UI_RENDER_WORKERS`, read by the shared code of `stack/ui` and set by a project in the hook of each job that does the work (CI-FP-4), as the other project values of the layers are. The jobs are the board job, the screenshot jobs and the accessibility jobs; a project that sets it in some hooks only gets the default in the others.
Its value is a whole number from 1 to 8, written in decimal digits. Unset or empty means 4. The value 1 is the serial behaviour of the layer before the variable existed: one page, one story or state at a time. The ceiling is 8: a measured run lost a story per run there (none at 4 or below), and more pages than 4 gain little and not steadily for more memory.
The count is the number of pages of one browser, each in a browser context of its own (UI-LAY-10); it is never a number of browsers or of processes. An illegal value is UI-LAY-11.

### UI-LAY-11 — A value of `UI_RENDER_WORKERS` that is not a whole number from 1 to 8 is exit 2 naming the variable, before a browser starts
- **kind:** req
- **depends:** UI-LAY-8

A value that is not a whole number of the form of UI-LAY-8, is 0 or is above 8 is a usage error: exit 2 with one message on standard error that names `UI_RENDER_WORKERS` and the value, before a browser starts and with nothing written. The scripts that open a browser check it before any other work that could fail later, and the scripts that never open one do not read it.

### UI-LAY-9 — The result of a run does not depend on `UI_RENDER_WORKERS`: the same findings in the same order, the same files and the same exit code
- **kind:** req
- **depends:** UI-LAY-8, UI-LAY-10, UI-BRD-16

For every legal value of `UI_RENDER_WORKERS` (UI-LAY-8) the same input gives the same standard output, the same lines on standard error, the same files below the output directory with the same bytes, and the same exit code. The order of the findings and of the report lines is the order the serial run printed, whatever order the pages finish in: a result is placed by the position of its story or state in the serial order, never by the time it completed.
The timeouts, the waits and the settle rules are unchanged and apply to each story or state on its own page; a story that is slower because other pages run beside it has the same bound as before. The isolation of each worker is UI-LAY-10.

### UI-LAY-10 — At most `UI_RENDER_WORKERS` stories or states are in the browser at once, each worker keeps the isolation of the serial code, and a failed run names the same story or state
- **kind:** req
- **depends:** UI-LAY-8, UI-LAY-9, UI-LAY-16, UI-WA-27, UI-WEB-671, UI-LAY-17

At most `UI_RENDER_WORKERS` stories or states are in the browser at any moment, and every page lives in a browser context of its own, closed with the browser. Each worker keeps the isolation the serial code gave it: a state that was opened in a fresh browser context of its own (UI-WA-27) is still opened in one, and a story that was opened on the one page of the run is opened on the page of its worker, one story at a time on that page.
A run that fails because a story or screen cannot be opened (its script's run-level error, not a UI-LAY-16 finding) names the one the serial run named: when pages fail, the failing story or state first in the serial order. After a failure nothing later in the serial order starts, those in flight finish, then the error is reported, so the message is the same for every legal value. Only the screenshot compare still starts earlier renders (UI-WEB-671), as one may set the serial run's failure or stop; the board and the accessibility scan start nothing more.

### UI-LAY-15 — A story or screen state that does not open in time is opened once more, in a new page of a new browser context
- **kind:** req
- **depends:** UI-LAY-9, UI-LAY-10, UI-LAY-16, UI-LAY-17, UI-WA-102, UI-WEB-292, UI-WEB-685

This rule and those of UI-LAY-16 and UI-LAY-17 are followed by the accessibility scan and the screenshot compare (UI-WEB-685) of the web and of React Native; the board and the one call of UI-WEB-292 do not follow them.
A story or screen state is not opened in time when its navigation, or the wait for the marker Storybook puts on the body of a shown or failed story (`sb-show-main` or `sb-show-errordisplay`), runs into its limit. The limit of the navigation is a fixed 30 s of the shared code, that of the marker wait is the story timeout; neither is an environment variable or a config key.
Such a state is opened once more, in a new page of a new browser context, with the same limits. The page that hung is closed with its context, under the 15 s of UI-WA-102, and is never used again; a worker whose page it was goes on with a new one. A state that opens at the second attempt is judged as any other, and one line on standard error says that it took two.

### UI-LAY-16 — A state that did not open twice gets a finding line of its own, and the run goes on
- **kind:** req
- **depends:** UI-LAY-9, UI-LAY-15, UI-LAY-17, UI-LAY-19

A story or screen state whose second attempt (UI-LAY-15) does not open in time either is no failure of the run: the other stories and states are still opened and checked. It gets one finding line that says it did not open, apart from the lines of what a check found in an opened state, so the exit code is 1. Nothing of it is judged, written or kept; what the run scanned or took besides it is written and published.
The result is that of the run with one worker (UI-LAY-9), the lines on standard error in the serial order included.
Apart from a frozen state (UI-LAY-19), every other failure ends the run as before: a story reported as failed to render, a failing `play`, a story that never goes quiet and a navigation refused at once (no server, a bad address). Such an end is exit 1 with a message on standard error; no error of an opening leaves a Node stack trace.

### UI-LAY-17 — After 5 states that did not open or froze twice the run stops, counted in the serial order
- **kind:** req
- **depends:** UI-LAY-9, UI-LAY-10, UI-LAY-16, UI-LAY-19

The fifth story or screen state of the serial order that did not open twice (UI-LAY-16) or froze (UI-LAY-19), both counted together, stops the run, so a dead application or server does not hold the runner for every state left. 5 is a fixed constant, with no environment variable and no config key.
Nothing of a state after that fifth one in the serial order is printed, written or kept, whatever `UI_RENDER_WORKERS` is (UI-LAY-9): once the stop is certain no state after the fifth is started, and what a worker had already done of a later one is dropped.
The run exits 1. It prints the findings it has of the states up to the stop, and one message on standard error names the five and says how many stories and screen states of the serial order after the fifth were not checked.

### UI-LAY-18 — A page that stops answering has frozen, the limit of one call to it being 30 s
- **kind:** req
- **depends:** UI-LAY-15, UI-LAY-19, UI-WA-11, UI-WA-30, UI-WA-47, UI-WA-48, UI-WA-83, UI-WEB-28, UI-WEB-303

In the scan and the compare of the web and of React Native, each call to an open page of a built Storybook, a served screen or a sample (in a document or frame, as the settle of UI-WEB-28, a viewport change, input, a picture) has a limit: a fixed 30 s of the shared code, with no environment variable and no config key. A page that does not answer a call within it has frozen.
A call that waits for a condition of the page (an element visible or ready, a sample or preview loaded) makes a freeze after the limit only if the page does not answer a short call either, within up to 5 s more; else it ends with its own time-out.
The limit bounds one call, not a state: a long keyboard walk (UI-WA-11) that is answered is never cut, and a page busy for some seconds is judged as usual.
Navigation and the marker wait are UI-LAY-15. A wait with its own limit and outcome keeps both (UI-WEB-303; a screen: UI-WA-47, UI-WA-30, UI-WA-48; a frame: UI-WA-83); a later call is under this rule.

### UI-LAY-19 — A frozen state is tried once more in a new page, then is a `frozen` finding line and counts toward the stop
- **kind:** req
- **depends:** UI-LAY-9, UI-LAY-15, UI-LAY-16, UI-LAY-17, UI-LAY-18, UI-WA-102, UI-WEB-691

A story, screen state or sample (a state here and in UI-LAY-17) whose page froze (UI-LAY-18) is tried once more from the start, in a new page of a new browser context, with the same limits. It has two attempts in all, not opening (UI-LAY-15) and freezing counted alike; the second decides.
The frozen page is closed with its context, under the 15 s of UI-WA-102, gets no other call and is not used again; its worker goes on with a new one. No browser process of the run is left behind at its end.
Nothing of a frozen attempt is judged, written, published or kept, what was read before the freeze included. A second attempt that answers is treated as any other.
A state whose second attempt freezes gets the one line of UI-LAY-16 with `frozen` in place of `open` (a web sample: UI-WEB-691), the run goes on and exits 1, and it counts toward the stop of UI-LAY-17. The result is that of the run with one worker (UI-LAY-9).

### UI-LAY-20 — Standard error says that a frozen state answered at the second attempt, and that states froze when the run stops
- **kind:** req
- **depends:** UI-LAY-15, UI-LAY-17, UI-LAY-19

A state whose first attempt froze (UI-LAY-19) and whose second answered gives the line `<command>: <state> answered at the second attempt`; one whose first attempt did not open keeps the words `opened at the second attempt` (UI-LAY-15).
Where at least one of the five states of the stop of UI-LAY-17 froze, its line reads `did not open or froze` where it otherwise reads `did not open`: `<command>: stopped after 5 states that did not open or froze: <state>, <state>, <state>, <state>, <state>; <N> not checked`.
