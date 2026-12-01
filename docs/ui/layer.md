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

### UI-LAY-7 — Each of the three UI layers `stack/ui`, `stack/ui-web` and `stack/angular` has a `qa` row in its index
- **kind:** req
- **depends:** UI-LAY-1, UI-IFC-15, UI-WEB-47, UI-ANG-31

The index of each of the three layers has a row for the role `qa`, because QA verifies what these layers bind and a binding file read by no verifying role reaches no check. The rows are those of UI-IFC-15 (`interface.md`), UI-WEB-47 (`style.md`) and UI-ANG-31 (`invariants.md`); besides the first, `stack/ui` has a `qa` row for `accessibility.md`. Every `qa` row has a non-empty `when` and names its file and the anchors to read.

### UI-LAY-6 — The UI layers declare in their manifests every project-owned config file their documentation tells the consumer to create
- **kind:** req
- **depends:** UI-LAY-1, UI-WEB-2, UI-RN-2, VEN-PFILE-1, VEN-PFILE-6

`stack/ui/layer.json` declares `.claude/ui-linkage.json`, `.claude/ui-affected.json`, `.claude/ui-locale.json`, `.claude/ui-design.json`, `.claude/ui-translator.json` and `.claude/ui-structure.json`; `stack/ui-web/layer.json` declares `.claude/ui-web.json`; `stack/ui-react-native/layer.json` declares `.claude/ui-react-native.json`. The two platform layers keep `ui-affected.json` with `stack/ui`, which each of them requires.
A consumer that selects a UI layer commits these files without the drift guard reporting them; one that has not selected the layer that declares a file is still told about it.
