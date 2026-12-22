# Angular — invariants of the application code

Ten invariants for an Angular web frontend. Each is one section with a stable anchor.

`src/` and `design/` paths are read from the application root (`appRoot`).

<!-- id: layers -->
## Layers

Four layers: `core` (the model, stores, commands and adapters, no Angular), `ui` (the palette: base elements in `src/ui/base/` and the blocks that need nothing from a feature in `src/ui/blocks/`), `features` (the screens and the blocks of features), `app` (the shell: routing, layouts, i18n, wiring).
Imports only go down: `features` imports `ui` and `core`; `core` imports none of them and no `@angular/*`; `ui` never imports `features` or `app`. Within `ui`, a block (`src/ui/blocks/`) may import `core`, its store signals and commands only, never adapters, HTTP, routes or permission logic (UI-STR-7), and a base element (`src/ui/base/`) imports no `core`. Palette groups may import each other, without cycles.

<!-- id: feature-entry -->
## Features among themselves

Features among themselves go only through `index.ts`, without cycles.

<!-- id: adapter-wiring -->
## Only `app` wires adapters

Only `app` wires adapters: only the shell decides whether the real API or a mock backs a store.

<!-- id: data-flow -->
## Data flow

Server state lives in `core` stores keyed by entity id and reaches views as signals. Data goes down through inputs, events go up through outputs and commands into `core`. A base element has inputs and outputs only; a block may bind to an entity by id and read it from the store as a signal, and no block calls HTTP (UI-STR-7). Where the server pushes updates itself, the stores accept them too, not only responses to their own requests.

<!-- id: own-model -->
## The front owns its model

Backend DTOs live only in `core/adapters/api` and are mapped there; nothing outside sees a DTO shape. <!-- check-references: allow -->

<!-- id: no-literal-text -->
## No literal text

Templates and code carry translation keys only. Backend error text is never shown; the error shown is chosen by a machine-readable code.

<!-- id: hide-not-deny -->
## Hiding is not denying

Data a user must not see is never sent to that user's client; the front never relies on hiding it in the UI.

<!-- id: heavy-islands -->
## Heavy islands

Heavy islands (canvas/WebGL, voice and the like) are `core` code behind a thin Angular wrapper, so they do not depend on the framework.

<!-- id: styles-and-behaviour -->
## Styles and behaviour

Styles are the Designer's, behaviour the Coder's. A palette component links the stylesheet or stylesheets of its element (the `styles` of its spec) through `styleUrl` or `styleUrls`, writes no CSS of its own, and writes `encapsulation: ViewEncapsulation.None` explicitly in the object passed to `@Component(`. Angular must not rewrite the element stylesheet, so that it cascades in the application exactly as in the Designer's plain-CSS samples and mockups: emulated encapsulation adds attributes to every node and selector, and breaks host-rooted elements and projected content. The boundary of the element's styles is the `@scope` block of the element stylesheet (`stack/ui-web/style.md`), checked by `ui-web-stylelint`, not Angular.

A feature component carries no styles, with one exception: a screen (a unit under `<src>/features/<feature>/screens/`) links exactly one stylesheet, its own, in the `design/` subfolder of its folder (UI-STP-10), through `styleUrl` or `styleUrls`, with `encapsulation: ViewEncapsulation.None` like a palette component. The stylesheet of a block, a screen and a layout has layout properties and token values only, and only the stylesheet of a base element paints (UI-DSG-40). Every other feature component links none, and no feature component has inline `styles` or a `<style>` element.

A screen is layout plus its states, built only from blocks (UI-STR-5), and any text goes through a palette element. The blocks of a feature under `blocks/` follow the same template rule as its screens. The template of a feature component holds only:
* the containers `div`, `section`, `main`, `nav`, `header`, `footer`, `aside`, `article`, `ul`, `ol`, `li`, `ng-container` and `ng-template`;
* palette components, components of the same feature and entry components of other features, and `router-outlet`;
* Angular control flow (`@if`, `@for`, `@switch`, `@defer`, `@let`).
It holds no other tag (`p`, `h1` to `h6`, `span`, `button`, `input`, `img`, `svg`, `a`, `label`), no text node, no interpolation `{{ ... }}` in a text position, and none of the attributes `title`, `placeholder`, `alt`, `aria-label` and `label` on a container; on a component they are its inputs and are allowed. `angular-structure` checks this (`feature-styles`, `screen-template`).

<!-- id: linter -->
## The linter

The layer ships an extendable `eslint.boundaries` config under `.claude/` (the project passes its own paths; updates arrive with the instructions sync, the same pattern as the `stack/ui-web` stylelint config) that checks `#layers`, `#feature-entry` and `#adapter-wiring` (including no cycles between palette groups) and no cycles between features. Every violation message names its rule.

An inline disable that names or covers a rule of this linter is forbidden, in any form: `eslint-disable`, `eslint-disable-line`, `eslint-disable-next-line`, and `eslint-disable` at the top of a file. The rules are `boundaries/dependencies` (the layer arrows, the entry of a feature and the wiring of adapters), `angular-boundaries/no-cycle` (the cycles), and any name that starts with `angular-boundaries/`. A disable without a rule list covers every rule, so it counts as covering these. A violation is fixed in the code, never silenced; a disable of an unrelated rule is not affected. The shipped config reports such a disable as an error naming the file, the line and the silenced rule, with one exception below, and the project sets that rule to off in no entry.
`@ts-ignore` and `@ts-expect-error` are forbidden where they hide a boundaries finding. The linter does not detect them (they silence a TypeScript error, not an ESLint report), nor an inline `/* eslint boundaries/dependencies: "off" */` setting; the Reviewer rejects both.
A block `/* eslint-disable ... */` or an `eslint-disable-line` that also names the reporting rule `@eslint-community/eslint-comments/no-restricted-disable`, together with a boundaries rule or before it, is not reported either, because it disables the reporting rule itself and no config setting closes this; the ban still applies to it, and the `angular-structure` job reports it, because it reads the comment text and does not depend on the rule the comment disables. The `-next-line` form is reported by the config even when it names the reporting rule.
