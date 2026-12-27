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
- **depends:** UI-LAY-8, UI-LAY-9, UI-WA-27, UI-WEB-671

At most `UI_RENDER_WORKERS` stories or states are in the browser at any moment, and every page lives in a browser context of its own, closed with the browser. Each worker keeps the isolation the serial code gave it: a state that was opened in a fresh browser context of its own (UI-WA-27) is still opened in one, and a story that was opened on the one page of the run is opened on the page of its worker, one story at a time on that page.
A run that fails because a story or screen cannot be opened (the run-level error of its script, not a finding) names the one the serial run named: when pages fail, the failing story or state first in the serial order. After a failure nothing later in the serial order starts, those in flight finish, then the error is reported, so the message is the same for every legal value. Only the screenshot compare still starts earlier renders (UI-WEB-671), as one may be the failure the serial run names; the board and the accessibility scan start nothing more.
