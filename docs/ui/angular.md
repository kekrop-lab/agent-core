### UI-ANG-1 — The `stack/angular` layer holds the project structure and the stack conventions of an Angular web frontend
- **kind:** info
- **depends:** UI-WEB-1

It sits on top of `stack/ui-web` and adds only what depends on Angular: where the palette, the units, the features and the routes live in `src/`, the backend map, the description every public component starts with, and the stack the frontend is built on.
Everything web-specific (the style layer, the design tokens, the lint, Storybook for the coder palette, the screenshot checks) stays in `stack/ui-web`, and everything stack-neutral stays in `stack/ui`; both are used as they are.

### UI-ANG-2 — The layer requires `stack/ui-web` through its manifest
- **kind:** req
- **depends:** UI-ANG-1, UI-WEB-2, VEN-LREQ-1, VEN-LREQ-3, VEN-LREQ-4, VEN-LREQ-6

`stack/angular/layer.json` has the top-level key `requires` with the single entry `stack/ui-web`. Selecting `stack/angular` therefore selects `stack/ui-web`, announced on one line, and `stack/ui` arrives through `stack/ui-web` (UI-WEB-2). A selection that keeps `stack/angular` and drops `stack/ui-web` is refused.
The layer ships no role, so its manifest has no `roles` key.

### UI-ANG-3 — The layer has `index.md`, `README.md` and a topic file `structure.md` that holds the conventions under stable anchors
- **kind:** req
- **depends:** UI-ANG-1, MAP-STK-1, VEN-SEAM-5

`stack/angular/structure.md` holds the nine conventions of this layer and nothing else. Each convention is one section with its own heading and a stable anchor: `#palette`, `#unit-folder`, `#palette-size`, `#feature`, `#no-shared-feature`, `#routing`, `#backend-map`, `#description`, `#stack`.
A section states the convention in the owner's agreed wording, adding and dropping nothing.

### UI-ANG-4 — The index routes `coder`, `reviewer` and `tech-writer` to the topic file by section
- **kind:** req
- **depends:** UI-ANG-3, VEN-SEAM-5

`stack/angular/index.md` has three rows for `structure.md`. `coder`: `#palette`, `#unit-folder`, `#palette-size`, `#feature`, `#no-shared-feature`, `#routing` and `#stack`, when creating a unit, a feature or a route. `reviewer`: the same sections, when the diff adds or moves files under `src/`. `tech-writer`: `#backend-map` and `#description`.

### UI-ANG-5 — The layer ships no role and no CI job
- **kind:** info
- **depends:** UI-ANG-1, UI-ANG-2, UI-ANG-27, UI-ANG-29

The layer ships no role (UI-ANG-2) and no CI fragment. Its only tooling is the ESLint config and the cycle rule of UI-ANG-27 and UI-ANG-29, which the project runs from its own ESLint config; no job is added to the pipeline.

### UI-ANG-6 — The layer is listed wherever the repository enumerates the selectable stack layers
- **kind:** req
- **depends:** UI-ANG-1, MAP-STK-7, MAP-LAY-1

The enumeration of the layers in the facts of the repository layout (MAP-STK-7 and the layout fact that lists what `stack/<name>/` holds) names `angular` next to `ui-web` and `ui-react-native`, as does every other place that lists the selectable layers (the README, the help and the validation of `bootstrap.sh`), the same way `stack/ui-react-native` is listed.

### UI-ANG-7 — The palette components live only in `src/ui/<group>/<element>/`, and nothing else lives in `src/ui/`
- **kind:** req
- **depends:** UI-ANG-3, UI-LAY-2

Palette components live only in `src/ui/<group>/<element>/`. Groups are by meaning (for example `inputs/`, `buttons/`, `layout/`); the group names are the project's choice. Nothing else lives in `src/ui/`.

### UI-ANG-8 — Each component, directive and pipe has its own folder, with its test beside it
- **kind:** req
- **depends:** UI-ANG-7, UI-WEB-15

Each component, directive or pipe has its own folder: `<name>.ts`, `<name>.spec.ts`, plus the template and styles when they are separate files. A component also has `<name>.stories.ts`; a directive or a pipe has no story. Tests sit next to the unit.

### UI-ANG-9 — A palette folder holds at most 5 files, as an instruction with no mechanical check
- **kind:** req
- **depends:** UI-ANG-7, UI-ANG-8

At most 5 files per palette folder. More means splitting into subfolders. This is an instruction only, with no mechanical check.
For the rest of the code it is a wish, not a rule: a folder that has grown is split into subfolders by meaning.

### UI-ANG-10 — A feature is `src/features/<feature>/{pages,components,routing}/` plus `index.ts`, its only entry from outside
- **kind:** req
- **depends:** UI-ANG-3

A feature is `src/features/<feature>/{pages,components,routing}/` plus `index.ts`, its only entry from outside. A page also has its own folder with its own test.
A feature holds only the folders it needs: a feature with no pages, such as a service, a pipe or a signal bridge, has no `pages/` and no `routing/`, and `index.ts` stays.

### UI-ANG-11 — There is no grab-bag shared package; a feature several features need is one named capability
- **kind:** req
- **depends:** UI-ANG-10, UI-ANG-7, UI-ANG-19

A grab-bag package (`shared`, `common`, `utils`, or any feature that mixes unrelated things) stays forbidden.
A feature that several features need is allowed when it is one concrete capability, in its own package named after that capability (`src/features/<capability>/`, for example `src/features/session/`), and other features reach it only through its `index.ts` (UI-ANG-19).
What several features need goes elsewhere in every other case: UI to the palette, logic to `core`, test helpers to `src/testing/`.
No new layer is added and the layer arrows do not change. The entry-only import between features is checked by the linter (UI-ANG-19); whether a feature is one capability or a grab-bag is a review judgement.

### UI-ANG-12 — The application's routes and guards live in `src/app/routing/`, and a feature keeps its own lazy routes and paths in its own `routing/`
- **kind:** req
- **depends:** UI-ANG-10

The application's routes and guards live in `src/app/routing/`; a feature keeps its own lazy routes and paths in its own `routing/`.

### UI-ANG-13 — `core/adapters/api/README.md` holds the backend map: port method, HTTP method and path, the refusal codes it maps
- **kind:** req
- **depends:** UI-ANG-3

`core/adapters/api/README.md` holds a table: port method -> HTTP method and path -> the refusal codes it maps.

### UI-ANG-14 — Every public component starts with a short description of what it is, its inputs and its outputs
- **kind:** req
- **depends:** UI-ANG-3

Every public component starts with a short description: what it is, its inputs, its outputs.

### UI-ANG-15 — The stack is signals, standalone components, OnPush, Angular CDK headless primitives with an own visual design, Transloco keys only, Vitest and Playwright, with Storybook as the catalogue of states
- **kind:** req
- **depends:** UI-ANG-3, UI-WEB-15, UI-WEB-18, UI-LOC-1

Signals, standalone components, OnPush, Angular CDK headless primitives with an own visual design, Transloco keys only, Vitest, Playwright. Storybook is the catalogue of every state of a component and is not part of the application build.

### UI-ANG-16 — The layer holds the invariants in a second topic file `invariants.md`, with ten sections under stable anchors
- **kind:** req
- **depends:** UI-ANG-3

`stack/angular/invariants.md` holds the ten invariants of this layer and nothing else. Each is one section with its own heading and a stable anchor: `#layers`, `#feature-entry`, `#adapter-wiring`, `#data-flow`, `#own-model`, `#no-literal-text`, `#hide-not-deny`, `#heavy-islands`, `#styles-and-behaviour`, `#linter`.
A section states the invariant in the owner's agreed wording, adding and dropping nothing. `structure.md` is unchanged and still holds its nine conventions only.

### UI-ANG-17 — The index routes `coder` and `reviewer` to `invariants.md` always
- **kind:** req
- **depends:** UI-ANG-16, UI-ANG-4, VEN-SEAM-5

`stack/angular/index.md` has, besides the three rows of UI-ANG-4, a row for `coder` and a row for `reviewer`, each naming `invariants.md` with `always` as the condition. The invariants bind every change to the application code, so they are read on every dispatch of these two roles and not only when a file is created or moved. The `tech-writer` has no row for `invariants.md`.

### UI-ANG-18 — The layers are `core`, `ui`, `features` and `app`, imports go only down, and palette groups import each other without cycles
- **kind:** req
- **depends:** UI-ANG-16, UI-ANG-7

`#layers` states four layers: `core` (the model, stores, commands and adapters, no Angular), `ui` (the palette, presentational components only), `features` (the pages and smart components of features), `app` (the shell: routing, layout, i18n, wiring).
Imports only go down: `features` imports `ui` and `core`; `ui` imports neither `core`, `features` nor `app`; `core` imports none of them and no `@angular/*`. Palette groups may import each other, without cycles.

### UI-ANG-19 — Features reach each other only through `index.ts`, without cycles, and only `app` wires adapters
- **kind:** req
- **depends:** UI-ANG-16, UI-ANG-10

`#feature-entry` states that features among themselves go only through `index.ts`, without cycles.
`#adapter-wiring` states that only `app` wires adapters: only the shell decides whether the real API or a mock backs a store.

### UI-ANG-20 — Server state lives in `core` stores keyed by entity id and reaches views as signals, and the stores accept server pushes
- **kind:** req
- **depends:** UI-ANG-16, UI-ANG-15

`#data-flow` states: server state lives in `core` stores keyed by entity id and reaches views as signals. Data goes down through inputs, events go up through outputs and commands into `core`. Where the server pushes updates itself, the stores accept them too, not only responses to their own requests.

### UI-ANG-21 — The front owns its model: backend DTOs live only in `core/adapters/api`
- **kind:** req
- **depends:** UI-ANG-16, UI-ANG-13

`#own-model` states: backend DTOs live only in `core/adapters/api` and are mapped there; nothing outside sees a DTO shape.

### UI-ANG-22 — Templates and code carry translation keys only, and the error shown is chosen by a machine-readable code
- **kind:** req
- **depends:** UI-ANG-16, UI-ANG-15

`#no-literal-text` states: templates and code carry translation keys only. Backend error text is never shown; the error shown is chosen by a machine-readable code.

### UI-ANG-23 — Data a user must not see is never sent to that user's client
- **kind:** req
- **depends:** UI-ANG-16

`#hide-not-deny` states: data a user must not see is never sent to that user's client; the front never relies on hiding it in the UI.

### UI-ANG-24 — A heavy island is `core` code behind a thin Angular wrapper
- **kind:** req
- **depends:** UI-ANG-16, UI-ANG-18

`#heavy-islands` states: heavy islands (canvas/WebGL, voice and the like) are `core` code behind a thin Angular wrapper, so they do not depend on the framework.

### UI-ANG-25 — Styles are the Designer's, behaviour the Coder's, and a feature component carries no styles
- **kind:** req
- **depends:** UI-ANG-16, UI-ANG-10

`#styles-and-behaviour` states: styles are the Designer's, behaviour the Coder's. Feature components carry no styles.

### UI-ANG-26 — Only the layers, the entry of a feature, the wiring of adapters and the cycles are checked; the other invariants are review judgements
- **kind:** info
- **depends:** UI-ANG-18, UI-ANG-19, UI-ANG-20, UI-ANG-21, UI-ANG-22, UI-ANG-23, UI-ANG-24, UI-ANG-25

The linter of this layer checks the import arrows of the layers, the entry of a feature through `index.ts`, the wiring of adapters by `app` alone, and the absence of cycles between palette groups and between features. The data flow, the model ownership, the translation keys, the data a client receives, the heavy islands and the styles of a feature component are not checked; the Coder follows them and the Reviewer judges them.

### UI-ANG-27 — The layer ships an extendable ESLint flat config `eslint.boundaries.mjs` under `tooling/`, consumed by import with the project's paths as options
- **kind:** req
- **depends:** UI-ANG-1, UI-ANG-18, UI-WEB-13, VEN-SEAM-5

`stack/angular/tooling/eslint.boundaries.mjs` is an ESLint flat config built on `eslint-plugin-boundaries`. It exports a function that takes the paths of the project and returns an array of flat-config entries; the project spreads it into its own ESLint config file and sets no rule of it to off. The same pattern as the stylelint config of `stack/ui-web`.
The options name the directories of `core`, `ui`, `features` and `app` relative to the repository root; each has a default of the form `src/<layer>`. A palette group is a direct subfolder of `ui`, a feature a direct subfolder of `features`, and the adapters are `core/adapters`.
The file is vendored with the layer, so a change to it reaches a consumer through the instructions sync and is never made by hand.

### UI-ANG-28 — The config reports a layer arrow, a deep feature import and an adapter import from outside `app`, each naming its rule
- **kind:** req
- **depends:** UI-ANG-27, UI-ANG-18, UI-ANG-19

The config reports four violations, each with a message that starts with `[angular-boundaries/<rule>]` and names the rule:
* `layer-direction`: a file imports a layer it may not import (`ui` imports `core`, `features` or `app`; `core` imports `ui`, `features` or `app`; `features` imports `app`).
* `core-no-angular`: a file of `core` imports `@angular/*`.
* `feature-entry`: a file imports a feature other than its own by anything but its `index.ts`.
* `adapter-wiring`: a file outside `app` and outside `core/adapters` imports from `core/adapters`.

### UI-ANG-29 — A custom rule reports a cycle between features and between palette groups, naming the cycle
- **kind:** req
- **depends:** UI-ANG-27, UI-ANG-18, UI-ANG-19

`stack/angular/tooling/angular-no-cycle.mjs` is a small ESLint rule shipped beside the config, because `eslint-plugin-boundaries` has no cycle check. It follows the imports between the features and between the palette groups and reports a cycle as `[angular-boundaries/feature-cycle]` or `[angular-boundaries/palette-cycle]`, listing the members of the cycle in order.
A one-way import between two palette groups is not a violation, and neither is an import of a group by a member of the same group.

### UI-ANG-30 — The README states the install command with exact versions and the one-line wiring of the config
- **kind:** req
- **depends:** UI-ANG-27

`stack/angular/README.md` has a table of tool versions, the only place a version is stated, with `eslint` and `eslint-plugin-boundaries` each at one exact version, never a range or `latest`: `eslint` 10.14.0 and `eslint-plugin-boundaries` 7.4.2. It states the install command `npm install --save-dev eslint@10.14.0 eslint-plugin-boundaries@7.4.2` and the wiring in the project's ESLint config file, which imports the config from `.claude/stack/angular/tooling/eslint.boundaries.mjs` and passes the project's paths.
