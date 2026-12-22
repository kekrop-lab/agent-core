# React — invariants of the application code

Ten invariants for a React web frontend. Each is one section with a stable anchor. A rule that names the ESLint config or `react-structure` is checked by that tool; every other rule the Reviewer judges.

`src/` and `design/` paths are read from the application root (`appRoot`).

<!-- id: layers -->
## Layers

Four layers: `core` (the model, stores, commands and adapters), `ui` (the palette: base elements in `src/ui/base/` and the blocks that need nothing from a feature in `src/ui/blocks/`), `features` (the screens and the blocks of features), `app` (the shell: routing, layouts, i18n, wiring).
Imports only go down: `features` imports `ui` and `core`; `core` imports no other layer; `ui` never imports `features` or `app`. Within `ui`, a block (`src/ui/blocks/`) may import `core`, the hooks and commands only, never adapters, HTTP, routes or permission logic (UI-STR-7), and a base element imports no `core`. Palette groups may import each other, without cycles. The ESLint config checks the arrows and the cycles; that a block imports only hooks and commands, the Reviewer judges.
`core` holds no React, with one exception: `src/core/hooks/`, the only folder of `core` that may import `react` and the React binding of a state or data library; a hook there gives the state and the commands of a store to the views. `react-dom` and React Router are forbidden in all of `core`, and so is JSX: `core` holds no `.tsx` file but a test. The ESLint config checks the imports of `react`, `react-dom` and React Router and the `.tsx` files; the binding of a library, and that blocks and features read `core` through these hooks, the Reviewer judges.

<!-- id: feature-entry -->
## Features among themselves

Features among themselves go only through `index.ts`, without cycles. The ESLint config checks this.

<!-- id: adapter-wiring -->
## Only `app` wires adapters

Only `app` wires adapters: only the shell decides whether the real API or a mock backs a store, and it holds the context providers. The ESLint config checks the adapter imports; that the providers stand in `app`, the Reviewer judges.

<!-- id: data-flow -->
## Data flow

Server state lives in `core` stores keyed by entity id, and requests in `core/adapters/api`; where the server pushes updates itself, the stores accept them too. Data goes down through props, events go up through callback props and commands into `core`. A base element has props only; a block may bind to an entity by id and read it through a hook of `core/hooks/`, and calls no HTTP (UI-STR-7). The Reviewer judges this. <!-- check-references: allow -->

<!-- id: own-model -->
## The front owns its model

Backend DTOs live only in `core/adapters/api` and are mapped there; nothing outside sees a DTO shape. The Reviewer judges this. <!-- check-references: allow -->

<!-- id: no-literal-text -->
## No literal text

Components and code carry translation keys only. Backend error text is never shown; the error shown is chosen by a machine-readable code. `react-structure` rejects literal text in the JSX of a feature component (`screen-template`); the rest the Reviewer and the checks of `stack/ui` judge.

<!-- id: hide-not-deny -->
## Hiding is not denying

Data a user must not see is never sent to that user's client; the front never relies on hiding it in the UI. The Reviewer judges this.

<!-- id: heavy-islands -->
## Heavy islands

Heavy islands (canvas/WebGL, voice and the like) are `core` code behind a thin React wrapper that lies outside `core`, so they do not depend on the framework. The Reviewer judges this.

<!-- id: styles-and-behaviour -->
## Styles and behaviour

Styles are the Designer's, behaviour the Coder's. A palette component links exactly the stylesheets of its element (the `styles` of its spec) with side-effect imports of the `.css` files (`import './design/button.css';`) and writes no CSS of its own. The boundary of the styles of an element is the `@scope` block of its stylesheet (`stack/ui-web/style.md`); what a stylesheet may hold is UI-DSG-40.
A screen (a unit under `src/features/<feature>/screens/`) links exactly one stylesheet, its own, `design/<screen>.css` of its folder, and a layout links its own from its `design/` in the same way; every other feature component links none, and a block of a feature that declares an element is a palette component. Global stylesheets and tokens are imported once, in the entry file `src/main.tsx`, and nowhere else in the application.
A component uses no CSS Modules (they rename the classes the Designer's samples use), no CSS-in-JS, no `<style>` element and no `style` prop, with one exception: a palette component may set the custom properties that its element lists in `customProperties`, as an object literal written in the attribute: `style={{ '--fill': value } as CSSProperties}` on the root of the element, as in the sample. Only listed names are set and the look stays in the stylesheet; every other `style` is a finding. `react-structure` reports a `<style>` element in any file under the features (`feature-styles`) and a `<style>` element outside the features (`inline-styles`), tests and stories aside.
A screen is layout plus its states, built only from blocks (UI-STR-5), and any text goes through a palette element. The JSX of a feature component, a block of a feature too, holds only:
* the containers of `screens.md#containers` and the fragment;
* components imported from `ui` or from `features`, and `Outlet`;
* components of the same file: a private helper function or class, or a constant that wraps a function written there (`memo`, `forwardRef`); their JSX is held to the same rules. A constant that only wraps or aliases an imported component is judged as that import, and `lazy(() => import(...))` by what it imports.

It holds no other element, no literal text (also none as a string or template literal in braces), and no literal value of `title`, `placeholder`, `alt`, `aria-label` or `label` on a container; on a component they are its props and are allowed. A `style` that arrives through a spread, and whether an expression such as `{title}` puts text outside a palette element, the Reviewer judges. `react-structure` reads JSX only: it does not see an element made with `createElement` or `cloneElement`, and the Reviewer rejects a `createElement` element in a feature or palette component.
`react-structure` checks the links of palette and feature components (`palette-styles`, `feature-styles`), CSS Modules, the `style` prop and `<style>` elements (`inline-styles`, under the features `feature-styles`) and the JSX of feature components (`screen-template`), and it allows the `style` of a palette component that the exception above describes; the link of a layout, the global imports and CSS-in-JS the Reviewer judges.

<!-- id: linter -->
## The linter

The layer ships an extendable `eslint.boundaries` config under `.claude/` (the project passes its own paths; updates arrive with the instructions sync) that checks `#layers`, `#feature-entry`, `#adapter-wiring` (including no cycles between palette groups) and no cycles between features. Every violation message names its rule. The cycle rule reads the path aliases of `tsconfig.json` itself; the layer rules see an aliased import only when the project gives them an `import/resolver` in a later entry.
An inline disable that names or covers a rule of this linter is forbidden, in any form: `eslint-disable`, `eslint-disable-line`, `eslint-disable-next-line`, and `eslint-disable` at the top of a file. The rules are `boundaries/dependencies`, `react-boundaries/no-cycle` and any name that starts with `react-boundaries/`. A disable without a rule list covers every rule. A violation is fixed in the code, never silenced; a disable of an unrelated rule is not affected. `@ts-ignore` and `@ts-expect-error` are forbidden where they hide a boundaries finding.
The ESLint config reports such a disable, except a block disable or an `eslint-disable-line` that also names the reporting rule `@eslint-community/eslint-comments/no-restricted-disable`; `react-structure` reports the forms that name such a rule or the reporting rule (`disable-ban`). `@ts-ignore`, `@ts-expect-error` and an inline rule setting such as `/* eslint boundaries/dependencies: "off" */` the Reviewer judges.
