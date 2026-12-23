# React — project structure and stack conventions

Nine conventions for a React web frontend. Each is one section with a stable anchor. A rule that names `react-structure` is checked by the structure checker of this layer (`tooling/react-structure.mjs`), one that names the ESLint config by `tooling/eslint.boundaries.mjs`; every other rule the Reviewer judges.

`src/` and `design/` paths are read from the application root (`appRoot`).

<!-- id: palette -->
## The palette apart

The palette is `src/ui/base/<group>/<element>/` (base elements) and `src/ui/blocks/<domain>/<element>/` (blocks), UI-STL-1; screens, blocks of features and layouts lie where UI-STL-2 and UI-STL-3 say, a layout in `src/app/layouts/<name>/`. Groups are by control type and domains by meaning (UI-STR-10). Nothing else lives in `src/ui/`, with one exception: the helpers of a group or a domain, in its `_support/` folder.
The other folders of the source tree are `src/core/` (with `core/adapters/` and `core/hooks/`, the hooks through which views read `core`), `src/features/`, `src/app/` (with `app/routing/`) and `src/testing/` for test helpers. <!-- check-references: allow -->
`react-structure` checks the placement of components (`palette`, `feature-layout`); `ui-structure-check` reports a component in `_support/` that draws a palette entity (`support-palette`, UI-SCK-30). A folder that holds only `design/` is no finding of `palette` or `feature-index`: the checker prints it as waiting for code. The imports between the layers are the ESLint config's (`invariants.md#layers`).

<!-- id: unit-folder -->
## A folder per component

The code is TypeScript; `react-structure` reports a `.jsx` file (`jsx-file`). A folder of a unit is named in kebab-case. A component is `<PascalName>.tsx`, its test `<PascalName>.test.tsx` and its story `<PascalName>.stories.tsx`, for a palette element only (a screen or a layout with a story for the UI board marks it by `screen`, UI-WEB-123). A hook is `use<Name>.ts`, its test `use<Name>.test.ts` or `use<Name>.test.tsx`. That the names have these forms, and that a palette element has its story, the Reviewer judges.
Each component has a folder of its own, with its test beside it, and each hook has its test beside it: `react-structure` checks both (`unit-folder`, `unit-test`, `screen-test`). The folder of an entity also holds its `design/` subfolder, the Designer's alone (UI-STR-8, UI-STR-11).
A file exports one component, and a private helper component may stand beside it; the rules for JSX apply to the whole file. That a file exports only one, the Reviewer judges.
A hook lies by the reach of its use and needs no folder of its own: one that reads `core` in `src/core/hooks/`; one used by a single unit in the folder of that unit; one for several units of a feature in `src/features/<feature>/hooks/`; one for a palette group in the `_support/` of the group. Where a hook lies, the Reviewer judges.

<!-- id: palette-size -->
## At most 5 files per palette folder

At most 5 files per palette folder. More means splitting into subfolders. The `_support/` subfolder of a group or a domain and a `design/` folder are outside the count. `react-structure` reports a folder over the count (`palette-size`).
For the rest of the code it is a wish, not a rule: a folder that has grown is split into subfolders by meaning.

<!-- id: feature -->
## A feature

A feature is `src/features/<feature>/{screens,blocks,routing}/` plus `index.ts`, its only entry from outside. A screen (`screens/<screen>/`, UI-STL-3) and a block of the feature (`blocks/<name>/`, UI-STL-2) each have their own folder with their own test; a block lives in the feature only when it needs something from it, every other block lives in `src/ui/blocks/`. The hooks that several units of the feature use lie in its `hooks/`. A feature holds only the folders it needs, and `index.ts` stays.
`react-structure` checks `index.ts` (`feature-index`) and the folders of the components (`feature-layout`); the ESLint config checks the entry-only import.

<!-- id: no-shared-feature -->
## No grab-bag shared package

A grab-bag package (`shared`, `common`, `utils`, or any feature that mixes unrelated things) stays forbidden.
A feature that several features need is allowed when it is one concrete capability, in its own package named after that capability (`src/features/<capability>/`), and other features reach it only through its `index.ts`.
What several features need goes elsewhere in every other case: UI to the palette, logic to `core`, test helpers to `src/testing/`.
The ESLint config checks the entry-only import; whether a feature is one capability or a grab-bag the Reviewer judges.

<!-- id: routing -->
## Routing

The routes and guards of the application live in `src/app/routing/`; a feature keeps its own lazy routes and paths in its own `routing/`. The Reviewer judges this.

<!-- id: backend-map -->
## The backend map

`core/adapters/api/README.md` holds a table: port method -> HTTP method and path -> the refusal codes it maps. The Reviewer judges it. <!-- check-references: allow -->

<!-- id: description -->
## Description

Every public component starts with a short doc comment (`/** ... */`): what it is, its props, its callbacks. `react-structure` checks that the comment stands before the component (`description`); that it says this and is true, the Reviewer judges.

<!-- id: stack -->
## Stack

Components are functions; a class is allowed only for an error boundary, which has no function form. The frontend is built with Vite and React Router and is tested with Vitest and Playwright. No state, data, form or translation library is prescribed: this layer says only where such code lives (`invariants.md#data-flow`). A headless component library under the project's own visual design is allowed, and none is prescribed. The Reviewer judges this.
