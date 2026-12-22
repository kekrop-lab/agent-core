### UI-RCT-20 — `stack/react` holds its conventions in `structure.md`, nine sections under stable anchors
- **kind:** req
- **depends:** UI-RCT-1, UI-ANG-3

`stack/react/structure.md` holds the conventions of the layer. Each is one section with its own heading and a stable anchor: `#palette`, `#unit-folder`, `#palette-size`, `#feature`, `#no-shared-feature`, `#routing`, `#backend-map`, `#description`, `#stack`.
A section states for each of its rules whether a tool checks it, the structure checker or the ESLint config, or the Reviewer judges it. It refers to a neutral rule of `stack/ui` or `stack/ui-web` and does not restate it.

### UI-RCT-21 — `stack/react` holds its invariants in `invariants.md`, ten sections under stable anchors
- **kind:** req
- **depends:** UI-RCT-20, UI-ANG-16

`stack/react/invariants.md` holds the invariants of the application code. Each is one section with its own heading and a stable anchor: `#layers`, `#feature-entry`, `#adapter-wiring`, `#data-flow`, `#own-model`, `#no-literal-text`, `#hide-not-deny`, `#heavy-islands`, `#styles-and-behaviour`, `#linter`.
A section states for each of its rules whether a tool checks it or the Reviewer judges it.

### UI-RCT-22 — The index routes the roles to `structure.md` and `invariants.md`
- **kind:** req
- **depends:** UI-RCT-20, UI-RCT-21, UI-RCT-41, UI-RCT-55, UI-ANG-4, UI-ANG-17, UI-ANG-31, UI-ANG-50, VEN-SEAM-5

`stack/react/index.md` routes `coder` and `reviewer` to `invariants.md` with `always`, and to `structure.md` by section on demand, each row with a non-empty `when`, by the same rules as UI-ANG-4 and UI-ANG-17. `tech-writer` is routed to `structure.md#backend-map` and `structure.md#description`, and `qa` to `invariants.md` by the same rules as UI-ANG-31.
A `coder` row and a `reviewer` row name the job `react-structure` being red and map each rule name of the checker (UI-RCT-41) to its section, by the same rules as UI-ANG-50; `inline-styles` maps to `invariants.md#styles-and-behaviour` and `jsx-file` (UI-RCT-55) to `structure.md#unit-folder`.

### UI-RCT-23 — The source tree has the layers `core`, `ui`, `features` and `app`, and `core/hooks/` is a folder of `core`
- **kind:** req
- **depends:** UI-RCT-20, UI-ANG-7, UI-ANG-10, UI-STL-1, UI-STL-2, UI-STL-3

The application lives in `src/{core,ui,features,app}`, with test helpers in `src/testing/`. The palette is `src/ui/base/<group>/<element>/` and `src/ui/blocks/<domain>/<element>/` (UI-STL-1), and `_support/` holds the helpers of a group, by the same rules as UI-ANG-7. Screens and blocks of features and the layouts lie where UI-STL-2 and UI-STL-3 say, a layout in `src/app/layouts/<name>/`.
The adapters are `src/core/adapters/`, the routes and guards of the application `src/app/routing/`, and the hooks through which views read `core` `src/core/hooks/`.
The structure checker checks the placement of components, the ESLint config the imports between the layers.

### UI-RCT-24 — Folders are kebab-case, a component is `<PascalName>.tsx` and a hook is `use<Name>.ts`
- **kind:** req
- **depends:** UI-RCT-20, UI-RCT-55

The code is TypeScript, and the structure checker reports a `.jsx` file (UI-RCT-55). A folder of a unit is named in kebab-case. A component is the file `<PascalName>.tsx`, its test `<PascalName>.test.tsx` and its story `<PascalName>.stories.tsx`; a story is for a palette element only. A hook is the file `use<Name>.ts`; its test beside it is `use<Name>.test.ts` or `use<Name>.test.tsx`.
The structure checker checks that the test is there. That the names have these forms, and that a palette element has its story, the Reviewer judges.

### UI-RCT-25 — Each component has a folder of its own, and each component and hook has its test beside it
- **kind:** req
- **depends:** UI-RCT-24, UI-RCT-56, UI-STP-10, UI-STR-8, UI-ANG-8

Each component has its own folder with the component, its test and, for a palette element, its story; a hook needs no folder of its own (UI-RCT-56). A file exports one component, and a private helper component may stand beside it; the rules for JSX apply to the whole file. That a file exports only one, the Reviewer judges. The stylesheet of a base element, a block, a screen or a layout lies in the `design/` subfolder of that folder (UI-STP-10), the Designer's (UI-STR-8). Which unit needs a story is as in UI-ANG-8.
The structure checker checks one component per folder and the test of a component and of a hook.

### UI-RCT-26 — A palette folder holds at most 5 files, and there is no grab-bag shared package
- **kind:** req
- **depends:** UI-RCT-23, UI-ANG-9, UI-ANG-11

A palette folder holds at most 5 files, by the same rules as UI-ANG-9, and the structure checker reports a folder over the count.
A grab-bag package is forbidden and a feature that several features need is one named capability, by the same rules as UI-ANG-11; test helpers go to `src/testing/`. That a feature is one capability and not a grab-bag, the Reviewer judges.

### UI-RCT-27 — A feature is `src/features/<feature>/{screens,blocks,routing}/` plus `index.ts`, its only entry from outside
- **kind:** req
- **depends:** UI-RCT-23, UI-RCT-56, UI-ANG-10

A feature is `src/features/<feature>/{screens,blocks,routing}/` plus `index.ts`, its only entry from outside, by the same rules as UI-ANG-10: a feature holds only the folders it needs, and `index.ts` stays. The hooks that several units of the feature use lie in its `hooks/` (UI-RCT-56).
The structure checker checks `index.ts` and the folders of the components, the ESLint config the entry-only import.

### UI-RCT-28 — Routes, the backend map and the description of a public component have fixed places
- **kind:** req
- **depends:** UI-RCT-23, UI-RCT-27, UI-ANG-12, UI-ANG-13, UI-ANG-14

The routes and guards of the application live in `src/app/routing/`, and a feature keeps its own lazy routes and paths in its `routing/`, by the same rules as UI-ANG-12. The Reviewer judges this.
`core/adapters/api/README.md` holds the backend map, by the same rules as UI-ANG-13. The Reviewer judges it.
Every public component starts with a short doc comment: what it is, its props, its callbacks. The structure checker checks that the comment is there; that it says this and is true, the Reviewer judges.

### UI-RCT-29 — Components are functions, and the layer prescribes no state, data, form or translation library
- **kind:** req
- **depends:** UI-RCT-1, UI-RCT-20

A component is a function. A class is allowed only for an error boundary, which has no function form. The Reviewer judges this.
No state, data, form or translation library is prescribed; the layer says only where such code lives. The frontend is built with Vite and React Router, and is tested with Vitest and Playwright. A headless component library under the project's own visual design is allowed, and none is prescribed. The Reviewer judges this.

### UI-RCT-30 — Imports go only down, and `core` holds no React outside `core/hooks/`
- **kind:** req
- **depends:** UI-RCT-21, UI-RCT-23, UI-ANG-18, UI-STR-7

The arrows of the layers are those of UI-ANG-18: `features` imports `ui` and `core`; `core` imports no other layer; `ui` imports no `features` or `app`; a block may import `core` and a base element never; palette groups import each other without cycles. The ESLint config checks these.
`core` holds no React, with one exception: `src/core/hooks/`, the only folder of `core` that may import `react` and the React binding of a state or data library. A hook there gives the state and the commands of a store to the views. `react-dom` and React Router are forbidden in all of `core`, and so is JSX: `core` holds no `.tsx` file but a test.
The ESLint config checks the imports of `react`, `react-dom` and React Router and the `.tsx` files. The binding of a library, and that blocks and features read `core` through these hooks, the Reviewer judges.

### UI-RCT-31 — Features reach each other only through `index.ts`, without cycles, and only `app` wires adapters
- **kind:** req
- **depends:** UI-RCT-21, UI-RCT-27, UI-ANG-19

Features among themselves go only through `index.ts`, without cycles, and only `app` wires adapters, by the same rules as UI-ANG-19: `app` chooses whether the real API or a mock backs a store and holds the context providers.
The ESLint config checks the entry, the cycles and the adapter imports. That the providers stand in `app`, the Reviewer judges.

### UI-RCT-32 — Data goes down through props and events go up through callback props and commands into `core`
- **kind:** req
- **depends:** UI-RCT-21, UI-RCT-30, UI-ANG-20, UI-ANG-21, UI-ANG-23, UI-STR-7

Server state lives in `core` stores keyed by entity id, and requests in `core/adapters/api`; the stores accept server pushes too. Data goes down through props, events go up through callback props and commands into `core`. A base element has props only; a block may bind to an entity by id and read it through a hook of `core/hooks/`, and calls no HTTP (UI-STR-7). The Reviewer judges this.
The front owns its model and data a user must not see is never sent to the client, by the same rules as UI-ANG-21 and UI-ANG-23. Where UI-ANG-20 says signals, a React view reads a store through a hook. The Reviewer judges them.

### UI-RCT-33 — Code carries translation keys only, and a heavy island is `core` code behind a thin React wrapper
- **kind:** req
- **depends:** UI-RCT-21, UI-RCT-30, UI-ANG-22, UI-ANG-24

Components and code carry translation keys only, and the error shown is chosen by a machine-readable code, by the same rules as UI-ANG-22. The structure checker rejects literal text in the JSX of a feature component; the rest the Reviewer and the checks of `stack/ui` judge.
A heavy island (canvas, WebGL, voice and the like) is `core` code behind a thin React wrapper that lies outside `core`, by the same rules as UI-ANG-24. The Reviewer judges this.

### UI-RCT-34 — A component links the stylesheet of its element with a plain side-effect import, and styles itself in no other way
- **kind:** req
- **depends:** UI-RCT-21, UI-RCT-23, UI-ANG-25, UI-ANG-73, UI-WEB-71, UI-DSG-40, UI-RCT-71

A palette component links exactly the stylesheets of its element (UI-WEB-71) with side-effect imports of the `.css` files and writes no CSS of its own. A screen links exactly one stylesheet, its own in `design/`, and a layout in the same way; every other feature component links none, and a block of a feature is a palette component, by the same rules as UI-ANG-73. Global stylesheets and tokens are imported once, in the entry file `src/main.tsx`, and nowhere else in the application. What a stylesheet may hold is as UI-DSG-40 says; styles are the Designer's and behaviour the Coder's, as in UI-ANG-25.
A component uses no CSS Modules, which rename the classes the Designer's samples use, no CSS-in-JS, no `<style>` element and no `style` prop, but for the custom properties that UI-RCT-71 lets a palette component set.

### UI-RCT-73 — The structure checker checks the style links, CSS Modules, `style` and `<style>`, and the Reviewer judges the rest
- **kind:** req
- **depends:** UI-RCT-34, UI-RCT-71

The structure checker checks the links of palette and feature components, CSS Modules, and the `style` prop (as UI-RCT-71 limits it) and `<style>` anywhere in the source; the link of a layout, the global imports, CSS-in-JS and what `createElement` makes the Reviewer judges.

### UI-RCT-35 — An inline disable that names or covers a rule of the React boundaries linter is forbidden
- **kind:** req
- **depends:** UI-RCT-21, UI-RCT-37, UI-RCT-38, UI-ANG-34, UI-ANG-33

The rules are `boundaries/dependencies`, `react-boundaries/no-cycle` and any name that starts with `react-boundaries/`. A disable of them is forbidden in every form, by the same rules as UI-ANG-34, `@ts-ignore` and `@ts-expect-error` included.
The ESLint config reports such a disable, except where UI-ANG-33 holds for it, and the structure checker reports the forms that name such a rule or the ban rule. `@ts-ignore`, `@ts-expect-error` and an inline rule setting the Reviewer judges.
