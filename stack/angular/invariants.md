# Angular — invariants of the application code

Ten invariants for an Angular web frontend. Each is one section with a stable anchor.

<!-- id: layers -->
## Layers

Four layers: `core` (the model, stores, commands and adapters, no Angular), `ui` (the palette, presentational components only), `features` (the pages and smart components of features), `app` (the shell: routing, layout, i18n, wiring).
Imports only go down: `features` imports `ui` and `core`; `ui` imports neither `core`, `features` nor `app`; `core` imports none of them and no `@angular/*`. Palette groups may import each other, without cycles.

<!-- id: feature-entry -->
## Features among themselves

Features among themselves go only through `index.ts`, without cycles.

<!-- id: adapter-wiring -->
## Only `app` wires adapters

Only `app` wires adapters: only the shell decides whether the real API or a mock backs a store.

<!-- id: data-flow -->
## Data flow

Server state lives in `core` stores keyed by entity id and reaches views as signals. Data goes down through inputs, events go up through outputs and commands into `core`. Where the server pushes updates itself, the stores accept them too, not only responses to their own requests.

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

Styles are the Designer's, behaviour the Coder's. Feature components carry no styles.

<!-- id: linter -->
## The linter

The layer ships an extendable `eslint.boundaries` config under `.claude/` (the project passes its own paths; updates arrive with the instructions sync, the same pattern as the `stack/ui-web` stylelint config) that checks `#layers`, `#feature-entry` and `#adapter-wiring` (including no cycles between palette groups) and no cycles between features. Every violation message names its rule.
