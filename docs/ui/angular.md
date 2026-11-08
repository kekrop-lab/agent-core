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

`stack/angular/index.md` has seven rows for `structure.md`: the five of this fact and the two of the structure checker, which name the job `angular-structure` and are stated in their own fact. `coder`: `#palette`, `#unit-folder`, `#palette-size`, `#feature`, `#no-shared-feature`, `#routing` and `#stack`, when creating a unit, a feature or a route. `reviewer`: the same sections, when the diff adds or moves files under `src/`. `tech-writer`: `#backend-map` and `#description`.
A second `coder` row names `#description` and `#backend-map`, when creating or changing a public component or a port method of the backend map. A second `reviewer` row names the same two sections, when the diff adds or changes a public component or touches the backend map. Each row has a non-empty `when`.

### UI-ANG-5 — The layer ships no role, the Storybook build script and templates, and one CI job, `angular-structure`
- **kind:** info
- **depends:** UI-ANG-1, UI-ANG-2, UI-ANG-27, UI-ANG-29, UI-ANG-37, UI-ANG-42, UI-ANG-49

The layer ships no role (UI-ANG-2). Its tooling is the ESLint config and the cycle rule of UI-ANG-27 and UI-ANG-29, which the project runs from its own ESLint config, and the Storybook build script of UI-ANG-37, which the screenshot jobs of `stack/ui-web` run in place of the default build command; no job runs the ESLint config, the cycle rule or the build script.
The layer ships one CI fragment, with the blocking job `angular-structure` that runs the structure checker (UI-ANG-42, UI-ANG-49); it is the only job the layer adds to the pipeline.

### UI-ANG-6 — The layer is listed wherever the repository enumerates the selectable stack layers
- **kind:** req
- **depends:** UI-ANG-1, MAP-STK-7, MAP-LAY-1

The enumeration of the layers in the facts of the repository layout (MAP-STK-7 and the layout fact that lists what `stack/<name>/` holds) names `angular` next to `ui-web` and `ui-react-native`, as does every other place that lists the selectable layers (the README, the help and the validation of `bootstrap.sh`), the same way `stack/ui-react-native` is listed.

### UI-ANG-7 — The palette components live only in `src/ui/<group>/<element>/`, and nothing else lives in `src/ui/`
- **kind:** req
- **depends:** UI-ANG-3, UI-LAY-2

Palette components live only in `src/ui/<group>/<element>/`. Groups are by meaning (for example `inputs/`, `buttons/`, `layout/`); the group names are the project's choice. Nothing else lives in `src/ui/`, with one exception: the helpers of a group.
The helpers of a group are the non-element code of that group alone (for example an id generator, a code-point counter, a Storybook-only state directive). They live in one dedicated subfolder, `src/ui/<group>/_support/`, and nowhere else in `src/ui/`. It holds no palette element.

### UI-ANG-8 — Each component, directive and pipe has its own folder, with its test beside it
- **kind:** req
- **depends:** UI-ANG-7, UI-WEB-15

Each component, directive or pipe has its own folder: `<name>.ts`, `<name>.spec.ts`, plus the template and styles when they are separate files. A palette element also has `<name>.stories.ts`, required for a palette element only; a feature component, a directive and a pipe have no story. Tests sit next to the unit.

### UI-ANG-9 — A palette folder holds at most 5 files, and the structure checker reports a folder over the count
- **kind:** req
- **depends:** UI-ANG-7, UI-ANG-8, UI-ANG-45

At most 5 files per palette folder. More means splitting into subfolders. The helper subfolder `src/ui/<group>/_support/` (UI-ANG-7) is outside this count. The structure checker reports a folder over the count (UI-ANG-45).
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

`stack/angular/index.md` has, besides the seven rows for `structure.md` of UI-ANG-4, a row for `coder` and a row for `reviewer`, each naming `invariants.md` with `always` as the condition. The invariants bind every change to the application code, so they are read on every dispatch of these two roles and not only when a file is created or moved. The `tech-writer` has no row for `invariants.md`.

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

### UI-ANG-26 — The linter checks the layers, the entry of a feature, the wiring of adapters and the cycles; the structure checker checks the folders, the description, the feature styles and the disable ban; the other invariants are review judgements
- **kind:** info
- **depends:** UI-ANG-18, UI-ANG-19, UI-ANG-20, UI-ANG-21, UI-ANG-22, UI-ANG-23, UI-ANG-24, UI-ANG-25, UI-ANG-34, UI-ANG-35, UI-ANG-36, UI-ANG-42, UI-ANG-43, UI-ANG-44, UI-ANG-45, UI-ANG-46, UI-ANG-47, UI-ANG-48

The linter of this layer checks the import arrows of the layers, the entry of a feature through `index.ts`, the wiring of adapters by `app` alone, and the absence of cycles between palette groups and between features. It also reports an inline `eslint-disable` that names or covers one of these rules (UI-ANG-34, UI-ANG-35).
The structure checker (UI-ANG-42) checks the folder layout of `structure.md`, the description of a public component, the absence of styles in a feature component, and an inline disable that names the ban rule or a boundaries rule (UI-ANG-44 to UI-ANG-48). The data flow, the model ownership, the translation keys, the data a client receives and the heavy islands are not checked by the layer; the Coder follows them and the Reviewer judges them. Literal user-visible text stays with `ui-locale-check` and is not checked by the structure checker.

### UI-ANG-27 — The layer ships an extendable ESLint flat config `eslint.boundaries.mjs` under `tooling/`, consumed by import with the project's paths as options
- **kind:** req
- **depends:** UI-ANG-1, UI-ANG-18, UI-WEB-13, VEN-SEAM-5, UI-ANG-35

`stack/angular/tooling/eslint.boundaries.mjs` is an ESLint flat config built on `eslint-plugin-boundaries` and `@eslint-community/eslint-plugin-eslint-comments`. It exports a function that takes the paths of the project and returns an array of flat-config entries; the project spreads it into its own ESLint config file and sets no rule of it to off, the rule that reports an inline disable (UI-ANG-35) included. The same pattern as the stylelint config of `stack/ui-web`.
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

### UI-ANG-31 — The index routes `qa` to `invariants.md` by section, when verifying that the application code keeps its boundaries
- **kind:** req
- **depends:** UI-ANG-16, UI-ANG-17, UI-ANG-27

`stack/angular/index.md` has a row for `qa` naming `invariants.md`, read when verifying that the application code keeps its layer boundaries. It names `invariants.md#linter` for what the shipped boundaries config checks, and `invariants.md#layers`, `invariants.md#feature-entry` and `invariants.md#adapter-wiring` for the rules the config checks. The row is on-demand, not `always`, and its `when` is non-empty.
`qa` has no row for `structure.md`.

### UI-ANG-30 — The README states the install command with exact versions and the one-line wiring of the config
- **kind:** req
- **depends:** UI-ANG-27

`stack/angular/README.md` has a table of tool versions, the only place a version is stated, with `eslint`, `eslint-plugin-boundaries` and `@eslint-community/eslint-plugin-eslint-comments` each at one exact version, never a range or `latest`: `eslint` 10.14.0, `eslint-plugin-boundaries` 7.4.2 and `@eslint-community/eslint-plugin-eslint-comments` 4.8.1. It states the install command `npm install --save-dev eslint@10.14.0 eslint-plugin-boundaries@7.4.2 @eslint-community/eslint-plugin-eslint-comments@4.8.1` and the wiring in the project's ESLint config file, which imports the config from `.claude/stack/angular/tooling/eslint.boundaries.mjs` and passes the project's paths.

### UI-ANG-34 — An inline disable that names or covers an `angular-boundaries/*` rule is forbidden
- **kind:** req
- **depends:** UI-ANG-16, UI-ANG-18, UI-ANG-19, UI-ANG-28, UI-ANG-29, UI-ANG-33, UI-ANG-36

`stack/angular/invariants.md#linter` forbids an inline ESLint disable, in any form, that names or covers a rule of the boundaries linter: `eslint-disable`, `eslint-disable-line`, `eslint-disable-next-line`, and `eslint-disable` at the top of a file. The rules are `boundaries/dependencies` (the layer arrows, the entry of a feature and the wiring of adapters, UI-ANG-28), `angular-boundaries/no-cycle` (the cycles, UI-ANG-29), and any name that starts with `angular-boundaries/`. A disable without a rule list covers every rule, so it counts as covering these. A violation is fixed in the code, never silenced; a disable of an unrelated rule is not affected.
`@ts-ignore` and `@ts-expect-error` are forbidden where they hide a boundaries finding. What the linter detects of this is stated in UI-ANG-36, and what it misses of a disable in UI-ANG-33.

### UI-ANG-35 — The shipped config reports such a disable as an error naming the file, the line and the silenced rule, and leaves unrelated disables alone
- **kind:** req
- **depends:** UI-ANG-27, UI-ANG-34, UI-ANG-33

`eslint.boundaries.mjs` registers `@eslint-community/eslint-plugin-eslint-comments` and sets its `no-restricted-disable` rule to `error` with the patterns `boundaries/*` and `angular-boundaries/*`, on the same files as the other rules of the config. The rule reports each disable form of UI-ANG-34 that names a restricted rule, and a disable without a rule list, with one exception: a block `/* eslint-disable ... */` comment or an `eslint-disable-line` directive that also names the ban rule `@eslint-community/eslint-comments/no-restricted-disable` itself, together with or before a boundaries rule, is not reported (UI-ANG-33); the report carries the file and the line, and names the silenced rule. A disable of any other rule, such as `no-console`, is not reported. The `eslint-disable-next-line` form is reported even when it names the ban rule.

### UI-ANG-36 — A `@ts-ignore`, a `@ts-expect-error` and an inline rule setting are not detected by the config
- **kind:** info
- **depends:** UI-ANG-34, UI-ANG-35, UI-ANG-48

The ban of UI-ANG-34 on `@ts-ignore` and `@ts-expect-error` is a review judgement. Both silence a TypeScript compiler error, not an ESLint report, so they cannot hide a boundaries finding, and no ESLint rule can tie one of them to a hidden boundaries finding. The config therefore does not report them, and the Reviewer rejects one that sits on an import a boundaries rule would otherwise judge.
An inline configuration comment that sets a restricted rule to off (`/* eslint boundaries/dependencies: "off" */`) is not a disable directive and is not reported by `no-restricted-disable`; the Reviewer judges it by the same ban. The `disable-ban` rule of the structure checker (UI-ANG-48) does not report it either, nor a `@ts-ignore` or a `@ts-expect-error`. The same rule does not report a directive with no rule list, which the config reports, nor a directive of unrelated rules only.

### UI-ANG-33 — A block or same-line disable that names the ban rule itself is not detected by the config, and is detected by the structure checker
- **kind:** info
- **depends:** UI-ANG-34, UI-ANG-35, UI-ANG-48

A block `/* eslint-disable ... */` comment that names the ban rule `@eslint-community/eslint-comments/no-restricted-disable` together with a boundaries rule, or before it, is not reported either, because it disables the reporting rule itself; no config-level setting closes this. The same holds for an `eslint-disable-line` directive that names the ban rule, in whichever position of the list: the report lands on the directive's own line, which the same directive suppresses. Only the `eslint-disable-next-line` form that names the ban rule is reported. The ban of UI-ANG-34 still applies to it, and the structure checker reports it (UI-ANG-48), because it reads the comment text and does not depend on the rule the comment disables.

### UI-ANG-32 — The fixture test of the config pins each disable form, the blanket disable and an unrelated disable
- **kind:** info
- **depends:** UI-ANG-35

The fixture test of the config lints one fixture per disable form, one blanket disable and one disable of an unrelated rule, and asserts the error and its rule name, or its absence.

### UI-ANG-37 — The Angular value of the Storybook build command is a script that builds through the Angular builder
- **kind:** req
- **depends:** UI-ANG-5, UI-WEB-33, UI-ANG-38

`stack/angular/tooling/angular-storybook-build.sh` is the Angular value of `UI_WEB_STORYBOOK_BUILD` (the resolution is UI-WEB-33), and its command is `sh .claude/stack/angular/tooling/angular-storybook-build.sh`. It reads `angular.json` in the working directory, finds the projects that have the target `build-storybook`, and when exactly one has it runs `npx ng run <project>:build-storybook`, so Storybook is built by the Angular builder `@storybook/angular:build-storybook` and not by the bare Storybook command.
It exits 2 and names the cause when `angular.json` is absent, when `angular.json` is not valid JSON (for example it has comments), when no project or more than one project has the target (the message lists them), or when the `outputDir` option of the target is set to another value than `storybook-static`, the directory the screenshot jobs read; an absent `outputDir` counts as `storybook-static`, the builder default. It sets no variable and needs no project name from the consumer.

### UI-ANG-38 — A template gives the `build-storybook` target of `angular.json`, which loads the token CSS and the style layer through the builder
- **kind:** req
- **depends:** UI-WEB-16, UI-ANG-37

`stack/angular/templates/storybook-target.json` is the target a consumer copies into the `architect` section of its application project in `angular.json`, as `build-storybook` (and `storybook` for the dev server). Its builder is `@storybook/angular:build-storybook`, with `configDir` `.storybook`, `outputDir` `storybook-static`, `compodoc` set to `false` and `styles` listing `design/style/tokens.css` first and then the style layer files in the order the Designer's samples load them (UI-WEB-16).
The Angular builder bundles the `styles` option and does not apply a CSS import written in `.storybook/preview.ts`, so for an Angular workspace the CSS is loaded by this option and by nothing else. A consumer whose style directory is not `design/style` changes the paths in `styles`.
The target sets `"compodoc": false` in `options` because in `@storybook/angular` 10.6.5 the builder default is `true` and it then runs Compodoc, which this layer does not pin.

### UI-ANG-39 — A template gives the Angular `.storybook/preview.ts`, which keeps the decorator and the pseudo-locale and imports no CSS
- **kind:** req
- **depends:** UI-WEB-16, UI-WEB-17, UI-WEB-18, UI-ANG-38

`stack/angular/templates/storybook-preview.ts` is the Angular copy of `stack/ui-web/templates/storybook-preview.ts` for `.storybook/preview.ts`. It has the same decorator that copies the `ds` and `state` parameters of a story to the page and the same import of the pseudo-locale script of `stack/ui`, and it has no CSS import: the token CSS and the style layer come from the `styles` option of UI-ANG-38.
A consumer of `stack/angular` copies this file and not the `stack/ui-web` one.

### UI-ANG-40 — The README install command pins `@storybook/angular` and its peer dependencies at exact versions
- **kind:** req
- **depends:** UI-ANG-30, UI-WEB-22

The version table of `stack/angular/README.md` has a row for `@storybook/angular` at the version of the Storybook row of `stack/ui-web` (10.6.5), and rows for the peer dependencies the package needs that a new Angular workspace does not list: `@angular-devkit/build-angular` 22.2.6, `@angular-devkit/architect` 0.2202.6, `@angular-devkit/core` 22.2.6 and `@angular/compiler-cli` 22.2.5. Each is exact, never a range or `latest`.
The README states the install command `npm install --save-dev storybook@10.6.5 @storybook/angular@10.6.5 @angular-devkit/build-angular@22.2.6 @angular-devkit/architect@0.2202.6 @angular-devkit/core@22.2.6 @angular/compiler-cli@22.2.5`, and a test keeps it equal to the table.

### UI-ANG-41 — The pinned peer versions were checked against the peer ranges of `@storybook/angular`, and the consumer's own Angular pins win
- **kind:** info
- **depends:** UI-ANG-40

The versions were read from the npm registry and each satisfies the peer range of `@storybook/angular` 10.6.5 (Angular packages `>=18.0.0 <23.0.0`, `@angular-devkit/architect` `>=0.1800.0 <0.2300.0`); no Storybook build was run with them. The Angular runtime packages (`@angular/core`, `@angular/cli`, `rxjs`, `zone.js`, `typescript`) are the workspace's own and are not installed by the command: the table lists the recorded versions, and a consumer's own pins take precedence over it as long as they stay in those ranges.

### UI-ANG-42 — The layer ships `angular-structure.mjs` under `tooling/`, run on the source directory, with exit 0 clean, 1 findings and 2 usage error
- **kind:** req
- **depends:** UI-ANG-1, UI-ANG-3, UI-ANG-26, UI-ANG-33, VEN-SEAM-5

`stack/angular/tooling/angular-structure.mjs` is a Node script with no dependency. The project runs it as `node .claude/stack/angular/tooling/angular-structure.mjs <src-dir>`, with the source directory of the project (for example `src`) as the one argument. It reads the files under that directory, skipping every `node_modules` folder and every `*.spec.ts`, `*.stories.ts` and `*.d.ts` file where a rule says so, and writes nothing.
Exit 0: no finding. Exit 1: at least one finding. Exit 2: a usage error, that is no argument, more than one, or an argument that is not a directory; the message goes to stderr and no finding is printed.
The script checks `structure.md` and the inline-disable ban of `invariants.md#linter` that the config cannot check (UI-ANG-33). It checks no literal user-visible text, which stays with `ui-locale-check`.

### UI-ANG-43 — A finding is one stdout line `<path>[:<line>]: [angular-structure/<rule>] <message>`, from nine fixed rule names
- **kind:** req
- **depends:** UI-ANG-42

The path is the argument joined with the path below it, with `/` on every platform; `<line>` (1-based) is present only for a rule that points into a file. The message is the fixed text of the rule, given in the fact of that rule. Findings are sorted by path, then line, then rule, and one place and rule is reported once.
The rule names are `unit-folder`, `unit-test`, `page-test`, `palette-size`, `feature-index`, `feature-layout`, `description`, `feature-styles` and `disable-ban`.
The last stdout line is `angular-structure: OK` on exit 0 and `angular-structure: <n> findings` on exit 1; it carries no `[angular-structure/` and is not a finding.
The `disable-ban` rule reads `.ts`, `.mts`, `.cts`, `.js`, `.mjs`, `.cjs` and `.html` files, specs and stories included; the other rules read the files named in their own facts.

### UI-ANG-44 — `unit-folder`, `unit-test` and `page-test` check a folder per unit and the test beside it
- **kind:** req
- **depends:** UI-ANG-8, UI-ANG-10, UI-ANG-43

A unit is a `.ts` file (not `*.spec.ts`, `*.stories.ts`, `*.d.ts`) in which a call `@Component(`, `@Directive(` or `@Pipe(` stands outside a comment; `<base>` is its file name without `.ts`. A page is a unit under `<src-dir>/features/<feature>/pages/`.
* `unit-folder`: path is a folder that holds more than one unit file; message `holds <n> components, directives or pipes, one per folder`.
* `unit-test`: path is a unit file outside the pages whose folder has no `<base>.spec.ts`; message `no <base>.spec.ts beside it`.
* `page-test`: the same, for a page; message `no <base>.spec.ts beside it`.

### UI-ANG-45 — `palette-size`, `feature-index` and `feature-layout` check the palette folders and the feature layout
- **kind:** req
- **depends:** UI-ANG-9, UI-ANG-10, UI-ANG-43, UI-ANG-44

* `palette-size`: for every folder at or below `<src-dir>/ui/`, the group folders included, except a folder named `_support` and everything below it, the files lying directly in it are counted (every file type, folders not counted). Over 5: path is the folder; message `<n> files, at most 5`.
* `feature-index`: path is a direct subfolder of `<src-dir>/features/` with no `index.ts`; message `no index.ts`.
* `feature-layout`: path is a component (a file with `@Component(`) under a feature folder, outside `pages/` and `components/`: message `component outside pages/ and components/`; or directly in `pages/`: message `component directly in pages/, not in its own folder`.
Another folder or file in a feature is not checked.

### UI-ANG-46 — `description` checks that an exported component class is preceded by a non-empty `/** */` comment
- **kind:** req
- **depends:** UI-ANG-14, UI-ANG-43

A public component is a class declared with `export` (also `export default` and `export abstract`) and decorated with `@Component(`, in a `.ts` file that is not a spec, a story or a `.d.ts`; a component class without `export`, a directive and a pipe are not checked. A description is a `/** ... */` block with only whitespace between its end and the first decorator of the class, whose text has at least one letter or digit; the text is what lies before the first line that starts with `@`, after removing `/**`, `*/` and the leading `*` of each line.
A `//` comment, a `/* */` block with one star and a comment elsewhere in the file are no description. Finding: path and the line of the first decorator; message `public component has no description comment`.
The checker does not read whether the text names the inputs and the outputs, nor whether it is true; the Reviewer judges that.

### UI-ANG-47 — `feature-styles` reports a style file, a styles property in the metadata and a `<style>` element in a feature
- **kind:** req
- **depends:** UI-ANG-25, UI-ANG-43

A feature component is a component (a file with `@Component(`) under `<src-dir>/features/`, in `pages/` and `components/` alike. Three things count, each with the message below:
* a `.css`, `.scss`, `.sass` or `.less` file anywhere under `<src-dir>/features/`: path is the file; message `style file in a feature`;
* a property `styles`, `styleUrl` or `styleUrls` in the object passed to `@Component(`: path and line of the property; message `styles in the component metadata`;
* an opening tag `<style` in a `.html` file under the features or in the `.ts` text of a feature component, outside a comment: path and line; message `<style> element in a template`.
A `[style.x]` binding, a `style` attribute and a `host` binding do not count; a component outside the features is not checked.

### UI-ANG-48 — `disable-ban` reports an inline disable that names the ban rule or a boundaries rule, in every directive form
- **kind:** req
- **depends:** UI-ANG-33, UI-ANG-34, UI-ANG-43

A directive is a comment (`/* */`, `//` or `<!-- -->`) whose text starts, after whitespace, with `eslint-disable`, `eslint-disable-line` or `eslint-disable-next-line` followed by whitespace or the end; `eslint-enable` is not one.
Its rule list is the text after the directive to the end of the comment, cut at the first run of two or more dashes that follows whitespace (the description separator of an ESLint directive, as in ` -- ` or ` --- `), split on commas and trimmed; line breaks count as whitespace. A name is banned when it is `@eslint-community/eslint-comments/no-restricted-disable` or starts with `boundaries/` or `angular-boundaries/`.
Finding: path and the line where the comment starts; message `inline disable names <rule>[, <rule>]`, the banned names in written order, each once. This reports the block and the `-line` forms that name the ban rule, which the config does not (UI-ANG-33).

### UI-ANG-49 — The shipped fragment `angular-structure.yml` defines the blocking job `angular-structure`, with no `rules:` filter
- **kind:** req
- **depends:** UI-ANG-5, UI-ANG-42, VEN-SEAM-9, VEN-SEAM-10, UI-WEB-23

`.claude/stack/angular/ci/angular-structure.yml` defines the job `angular-structure` in the `verify` stage, with `interruptible: true`, and extending two hidden jobs in this order: `.angular-structure-defaults`, which holds the image `node:26-alpine` and the `script` `node .claude/stack/angular/tooling/angular-structure.mjs src`, and the hook `.angular-structure-project`. The two keys sit in the defaults and not on the job itself, because a key set on the job would override the hook; the hook comes last, so what it sets wins. The job installs nothing.
The job is blocking and carries no `rules:` filter and no report-only mode: it runs on every merge request and default-branch pipeline, and exit 1 or 2 turns it red. The job name carries the layer's `angular-` prefix required of a fragment job. A project whose source directory is not `src` overrides `script` in its hook.

### UI-ANG-50 — The index routes `coder` and `reviewer` to the structure rules when `angular-structure` is red or the diff changes them
- **kind:** req
- **depends:** UI-ANG-4, UI-ANG-17, UI-ANG-43, UI-ANG-49

`stack/angular/index.md` has a row for `coder` and a row for `reviewer`, each naming `structure.md` as an on-demand file whose `when` names the job `angular-structure` being red. The `when` maps the rule of a finding to its section: `unit-folder`, `unit-test` and `page-test` to `structure.md#unit-folder`; `palette-size` to `structure.md#palette-size`; `feature-index` and `feature-layout` to `structure.md#feature`; `description` to `structure.md#description`; `feature-styles` to `invariants.md#styles-and-behaviour`; `disable-ban` to `invariants.md#linter`. The `invariants.md` sections are read already, by the `always` rows (UI-ANG-17).
