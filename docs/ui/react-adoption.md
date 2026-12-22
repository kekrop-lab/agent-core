### UI-RCT-60 — The layer ships a Storybook main configuration template for React with Vite
- **kind:** req
- **depends:** UI-RCT-1, UI-WEB-15

`stack/react/templates/storybook-main.ts` is copied to `.storybook/main.ts` of the application root. Its framework is `@storybook/react-vite`, and it collects the stories of `src/`, where the shared layers expect them: `<stem>.stories.<ext>` beside the component file (UI-WEB-15).

### UI-RCT-61 — The preview of a React project is the preview template of `stack/ui-web`, listing the global stylesheets of `src/main.tsx`
- **kind:** req
- **depends:** UI-RCT-34, UI-RCT-60, UI-WEB-16, UI-WEB-27, UI-WEB-73, UI-WEB-123

`stack/react` ships no preview file: `.storybook/preview.ts` is copied from the template of `stack/ui-web` (UI-WEB-16), and its stylesheet imports are the token CSS and the global stylesheets that the application imports in `src/main.tsx`, in the same order; the preview is no part of the application, so this is no second import in it (UI-RCT-34). It sets no theme attribute, since the shared layers read none.
The template's decorator marks the story on the page (UI-WEB-123). The root of the sample is the `data-ds` element that the component itself renders (UI-WEB-27), so the preview adds no wrapper with that attribute.

### UI-RCT-62 — Storybook of a React project is built with the bare build command of `stack/ui-web`
- **kind:** req
- **depends:** UI-RCT-60, UI-WEB-33

`stack/react/layer.json` declares no `storybookBuild`, and the layer ships no build script: the jobs build the project's Storybook with `npx storybook build -o storybook-static`, unless the project sets `UI_WEB_STORYBOOK_BUILD` (UI-WEB-33).

### UI-RCT-63 — The README names as supported only built majors of React and Vite, and takes the Storybook major from `stack/ui-web`
- **kind:** req
- **depends:** UI-RCT-60, UI-WEB-22

`stack/react/README.md` states the majors of React and of Vite that the templates of the layer support, and names as supported only majors with which a Storybook build of a project on these templates has succeeded. For Storybook the layer supports the major of the Storybook row of the version table of `stack/ui-web` (UI-WEB-22), which the README refers to, and the install command of `storybook` and `@storybook/react-vite` takes that major. It pins none of these packages to an exact version: they are the project's own dependencies.

### UI-RCT-64 — The README gives the steps for a new project
- **kind:** req
- **depends:** UI-RCT-16, UI-RCT-36, UI-RCT-60, UI-RCT-61, UI-RCT-62, UI-RCT-63, TOOL-ROOT-45

The steps of `stack/react/README.md` for a new project: select the layer; do the setup steps of the `stack/ui-web` README, which it links and does not repeat; lay the code out as `structure.md` says; state path aliases in `tsconfig.json` (UI-RCT-16); wire the ESLint config (UI-RCT-36); install Storybook (UI-RCT-63) and copy the two templates (UI-RCT-60, UI-RCT-61). It says that with a non-root `appRoot` the imports of `.claude/` in the copied preview take one more `../` per folder level.

### UI-RCT-65 — The README gives the steps for a project that runs `stack/ui-web` with no framework layer
- **kind:** req
- **depends:** UI-RCT-5, UI-RCT-16, UI-RCT-36, UI-RCT-60, UI-RCT-61, UI-RCT-66

The steps of `stack/react/README.md` for such a project: see what is red (UI-RCT-66); add `stack/react` to the `--layers` selection and sync; state path aliases in `tsconfig.json` (UI-RCT-16); wire the ESLint config (UI-RCT-36); add the Storybook main configuration (UI-RCT-60) where the project has none for React with Vite, and compare its preview with UI-RCT-61. The entity folders, passports and `.claude/` config files stay as they are (UI-RCT-5).

### UI-RCT-66 — The README says what is red on existing code at first and which command shows it before the layer is selected
- **kind:** req
- **depends:** UI-RCT-5, UI-RCT-40, UI-RCT-52, UI-SCK-39

`stack/react/README.md` says that code which departs from the structure of the layer turns the blocking job `react-structure` red. Before selecting the layer, a clone of the instructions repository at the tag to be vendored shows these findings: in the project's repository root, `node <clone>/stack/react/tooling/react-structure.mjs src`, which installs and writes nothing.
The findings of `ui-structure.cjs check` on screens and layouts (UI-RCT-5) show only after the layer is selected.

### UI-RCT-67 — The README says what the layer does not prescribe and that Angular and React in one `src` are not supported
- **kind:** req
- **depends:** UI-RCT-1, UI-RCT-57

`stack/react/README.md` says that the layer prescribes no state library, no data library, no form library and no translation library, and that one project with Angular and React code in one `src` is not supported (UI-RCT-57).

### UI-RCT-68 — `stack/react` is listed wherever the selectable stack layers are enumerated
- **kind:** req
- **depends:** UI-RCT-1, MAP-STK-7, MAP-LAY-1

Every place that lists the selectable stack layers, the repository `README.md` and the facts of the repository layout (MAP-STK-7, MAP-LAY-1) among them, names `react` beside `angular`.

### UI-RCT-69 — A React consumer is clean in the repository root and in `app/`, and a planted violation is found in both
- **kind:** req
- **depends:** UI-RCT-2, UI-RCT-53, UI-ROOT-19, VEN-LCHK-4

One small React project is bootstrapped with `--layers core,tooling,stack/react` twice: with the application in the repository root, and in `app/`, named by the layout file. `stack/ui-web` and `stack/ui` are added by the bootstrap itself.
In both, every local check of the selected layers, run as `bootstrap.sh` delivers it, passes with equal output. A violation planted at the same place of the application is reported in both.

### UI-RCT-70 — In the bootstrapped React consumer the drift guard is green in both layouts
- **kind:** req
- **depends:** UI-RCT-69, TOOL-ROOT-13, TOOL-ROOT-14

Right after `bootstrap.sh`, the drift guard passes in both layouts of UI-RCT-69.
