# Angular — project structure and stack conventions

Nine conventions for an Angular web frontend. Each is one section with a stable anchor.

`src/` and `design/` paths are read from the application root (`appRoot`).

<!-- id: palette -->
## The palette apart

Palette components live only in `src/ui/base/<group>/<element>/` (base elements) and `src/ui/blocks/<domain>/<element>/` (blocks), UI-ANG-7, UI-STL-1. Groups are by control type and domains by meaning (UI-STR-10); their names are the project's choice. Nothing else lives in `src/ui/`, with one exception: the helpers of a group.
The helpers of a group are the non-element code of that group or domain alone (for example an id generator, a code-point counter, a Storybook-only state directive). They live in one dedicated subfolder, `_support/`, of the group or domain folder, and nowhere else in `src/ui/`. It holds no palette element. No component in it draws a palette entity: `ui-structure-check` reports one that does (`support-palette`, UI-SCK-30); make it a block or a base element in its own folder, or draw its markup in the template of its user. The `angular-structure` job reports, under the rule `palette`, a folder of a group that holds no component and is not `_support/`. A folder that holds only `design/` is no finding of `palette` or `feature-index`: the job prints it as waiting for code.

<!-- id: unit-folder -->
## A folder per unit

Each component, directive or pipe has its own folder: `<name>.ts`, `<name>.spec.ts`, plus the template and styles when they are separate files. A palette element (a base element or a block, wherever its folder lies) also has `<name>.stories.ts`, required for a palette element only; a directive and a pipe have no story; a screen or a layout needs none, and one that has a story for the UI board marks it by `screen` instead of `ds` (UI-WEB-123). Tests sit next to the unit. The folder of an entity (a base element, a block, a screen or a layout) also holds its `design/` subfolder, the Designer's alone: the Coder writes nothing inside it, and code of an entity with no `design/` subfolder fails the merge gate (UI-STR-8, UI-STR-11).

<!-- id: palette-size -->
## At most 5 files per palette folder

At most 5 files per palette folder. More means splitting into subfolders. The helper subfolder `_support/` of a group or a domain (see `palette`) is outside this count. The `angular-structure` job reports a folder over the count.
For the rest of the code it is a wish, not a rule: a folder that has grown is split into subfolders by meaning.

<!-- id: feature -->
## A feature

A feature is `src/features/<feature>/{screens,blocks,routing}/` plus `index.ts`, its only entry from outside (UI-ANG-10). A screen (`screens/<screen>/`, UI-STL-3) and a block of the feature (`blocks/<name>/`, UI-STL-2) each have their own folder with their own test; a block lives in the feature only when it needs something from it, every other block lives in `src/ui/blocks/` (UI-STL-1, UI-STL-2). A layout lives in `src/app/layouts/<name>/` (UI-STL-3).
A feature holds only the folders it needs: a feature with no screens, such as a service, a pipe or a signal bridge, has no `screens/` and no `routing/`, and `index.ts` stays.

<!-- id: no-shared-feature -->
## No grab-bag shared package

A grab-bag package (`shared`, `common`, `utils`, or any feature that mixes unrelated things) stays forbidden.
A feature that several features need is allowed when it is one concrete capability, in its own package named after that capability (`src/features/<capability>/`, for example `src/features/session/`), and other features reach it only through its `index.ts`.
What several features need goes elsewhere in every other case: UI to the palette, logic to `core`, test helpers to `src/testing/`.
No new layer is added and the layer arrows do not change. The linter checks the entry-only import between features; whether a feature is one capability or a grab-bag is a review judgement.

<!-- id: routing -->
## Routing

The application's routes and guards live in `src/app/routing/`; a feature keeps its own lazy routes and paths in its own `routing/`.

<!-- id: backend-map -->
## The backend map

`core/adapters/api/README.md` holds a table: port method -> HTTP method and path -> the refusal codes it maps. <!-- check-references: allow -->

<!-- id: description -->
## Description

Every public component starts with a short description: what it is, its inputs, its outputs.

<!-- id: stack -->
## Stack

Signals, standalone components, OnPush, Angular CDK headless primitives with an own visual design, Transloco keys only, Vitest, Playwright. Storybook is the catalogue of every state of a component and is not part of the application build.
