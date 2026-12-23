# Angular Layer — README (human-facing)

**Not auto-read.** This file is for the person deciding whether to vendor `stack/angular` into a consumer. A role reads `index.md` (the machine-facing routing table) and the file it points at.

## Who needs this layer

An Angular web frontend. This layer is the Angular part on top of `stack/ui-web` (the style layer, the design tokens, the lint, Storybook for the coder palette, the screenshot checks) and, through it, the stack-neutral `stack/ui`. It adds only what depends on Angular: where the palette, the units, the features and the routes live in `src/`, the backend map, the description every public component starts with, and the stack the frontend is built on.

* **Selecting it:** `--layers core,tooling,stack/angular`. It requires `stack/ui-web`, which bootstrap adds on its own and announces on one line; `stack/ui` arrives through `stack/ui-web`. A selection that keeps `stack/angular` and drops `stack/ui-web` is refused.
* **It ships no role and one CI job.** The job `angular-structure` is blocking: it runs the structure checker over `src` (see "The structure checker" below). The rest of the layer is instruction text, one ESLint config, the Storybook build script and two Storybook templates. The ESLint config is not run by a job of the layer; that check is your own ESLint run, and the Storybook script is run by the screenshot jobs of `stack/ui-web`.
* **The conventions are partly checked.** The checker verifies the folder layout, the tests beside the units, the 5-file limit, the layout of a feature, the description of a public component, the absence of styles in a feature component (a screen may link its own stylesheet) and the elements and text of a feature template; the rest (for example whether a feature is one capability, or whether a description is true) the Coder follows and the Reviewer judges on a diff that adds or moves files under `src/`.
* **Of the invariants the linter checks the import arrows, the entry of a feature, the wiring of adapters and the cycles.** The rest are review judgements: the Coder follows them and the Reviewer judges them.

## What selecting it does to your project

| what | where | owner |
|---|---|---|
| the conventions (`structure.md`), the invariants (`invariants.md`), the ESLint config, the Storybook build script and the composition adapter that `stack/ui` reads the templates with (`tooling/`, declared by `compositionAdapter` in `layer.json`), the Prettier override of the application templates (`tooling/`, declared by `prettierOverrides`) and the Storybook templates (`templates/`), vendored | `.claude/stack/angular/` | agent-core (drift-guarded, never hand-edited) |
| the wiring of the config, with your own paths | your `eslint.config.*` | **you** |
| the job `angular-structure`, spliced into the managed block | your `.gitlab-ci.yml` | agent-core (the job); **you** (the optional `.angular-structure-project` hook) |
| its `localChecks` entry `angular-structure` (`node .claude/stack/angular/tooling/angular-structure.mjs src`), which `.claude/tooling/layer-checks.sh` runs | `.claude/stack/angular/layer.json` | agent-core (drift-guarded, never hand-edited) |
| the `build-storybook` target and the Storybook preview, copied from the templates | `angular.json`, `.storybook/preview.ts` | **you** |
| the layers it requires, vendored with it | `.claude/stack/ui-web/`, `.claude/stack/ui/` | agent-core |

The application may live in a subfolder of the repository: [Application sources in a subfolder](https://gitlab.com/kekrop-lab/agent-core/instructions/-/blob/master/README.md#application-sources-in-a-subfolder). <!-- check-references: allow -->

## What is in `structure.md`

Nine conventions, each one section with its own anchor:

| anchor | what it fixes |
|---|---|
| `palette` | the palette lives only in `src/ui/base/<group>/<element>/` (base elements) and `src/ui/blocks/<domain>/<element>/` (blocks); the helpers of a group live in its `_support/`, and no component there draws a palette entity (`support-palette` of `ui-structure-check`) |
| `unit-folder` | a folder per component, directive and pipe, with its test beside it; a story file for a palette element only (a base element or a block, wherever its folder lies); a directive and a pipe have none; a screen or a layout needs none, and one that has a story for the UI board marks it by `screen` instead of `ds` |
| `palette-size` | at most 5 files per palette folder; the `_support/` subfolder is outside the count |
| `feature` | a feature is `src/features/<feature>/{screens,blocks,routing}/` plus `index.ts`; it holds only the folders it needs |
| `no-shared-feature` | a grab-bag shared package is forbidden; a feature several features need is one named capability reached only through its `index.ts`; the rest goes to the palette, `core` or `src/testing/` |
| `routing` | where the application's routes and guards and a feature's own routes live |
| `backend-map` | the backend map: port method, HTTP method and path, the refusal codes it maps |
| `description` | the description every public component starts with |
| `stack` | signals, standalone components, OnPush, CDK primitives, Transloco, Vitest, Playwright, Storybook |

## What is in `invariants.md`

Ten invariants, each one section with its own anchor:

| anchor | what it fixes |
|---|---|
| `layers` | the four layers `core`, `ui`, `features`, `app`; imports only go down; palette groups import each other without cycles |
| `feature-entry` | features among themselves go only through `index.ts`, without cycles |
| `adapter-wiring` | only `app` wires adapters |
| `data-flow` | server state in `core` stores by entity id, signals to views, inputs down, outputs and commands up |
| `own-model` | backend DTOs live and are mapped only in `core/adapters/api` | <!-- check-references: allow -->
| `no-literal-text` | translation keys only; the error shown is chosen by a machine-readable code |
| `hide-not-deny` | data a user must not see is never sent to that user's client |
| `heavy-islands` | canvas, WebGL, voice: `core` code behind a thin Angular wrapper |
| `styles-and-behaviour` | styles are the Designer's, behaviour the Coder's; a palette component links its element's stylesheets and sets `encapsulation: ViewEncapsulation.None` explicitly; a feature component carries no styles |
| `linter` | the boundaries config the layer ships, and what it checks |

## Tool versions

One table, the only place a version is stated; the install commands below repeat the rows they name, and a test keeps them equal. Each is exact, never a range or `latest`. The two `test-only` rows are the versions the fixture tests of this repository install to parse TypeScript. They are not part of an install command below; your own ESLint config brings its parser.

| tool | version |
|---|---|
| eslint | 10.14.0 |
| eslint-plugin-boundaries | 7.4.2 |
| @storybook/angular | 10.6.5 |
| @angular-devkit/build-angular | 22.2.6 |
| @angular-devkit/architect | 0.2202.6 |
| @angular-devkit/core | 22.2.6 |
| @angular/compiler-cli | 22.2.5 |
| @eslint-community/eslint-plugin-eslint-comments | 4.8.1 |
| typescript-eslint (test-only) | 8.72.1 |
| typescript (test-only) | 6.0.3 |

## Formatting

The shared Prettier config of `stack/ui` (its one-line re-export is step 8 of the README of `stack/ui-web`) takes this layer's override from the `prettierOverrides` entry of `layer.json`: the HTML files under a `src` directory get the Angular parser, so `@if` and `@for` blocks and `@let` declarations are kept, and an HTML file outside `src` keeps the default HTML parser. Your config needs no edit for it. The ESLint config of this layer has no stylistic rules, so it does not conflict with Prettier.

## Storybook on Angular

`stack/ui-web` builds Storybook for the screenshot checks. In an Angular workspace Storybook must be built by the Angular builder, so this layer ships the Angular settings as files.

1. **Install** (`@storybook/angular` is at the Storybook version of the `stack/ui-web` table, 10.6.5; the other packages are its peers): `npm install --save-dev storybook@10.6.5 @storybook/angular@10.6.5 @angular-devkit/build-angular@22.2.6 @angular-devkit/architect@0.2202.6 @angular-devkit/core@22.2.6 @angular/compiler-cli@22.2.5`. The versions were read from the npm registry and each satisfies the peer range of `@storybook/angular`; no Storybook build was run with them. `@angular/core`, `@angular/cli`, `rxjs`, `zone.js` and `typescript` are the workspace's own and are not installed by the command; your own pins win as long as they stay within the peer ranges of `@storybook/angular`.
2. **The target.** Copy `.claude/stack/angular/templates/storybook-target.json` into the `architect` section of your application project in `angular.json` as `build-storybook` (and, with the builder `@storybook/angular:start-storybook`, as `storybook` for the dev server). Its `styles` option loads `design/style/tokens.css` first and then the global stylesheets only (the components link their own element stylesheets); change the paths if your style directory is not `design/style`. The Angular builder bundles `styles` and does not apply a CSS import in `.storybook/preview.ts`, so this option is the only place the CSS is loaded. `outputDir` must stay `storybook-static`. The target sets `"compodoc": false`: the builder default is `true`, and it would then run Compodoc, which this layer does not pin.
3. **The preview.** Copy `.claude/stack/angular/templates/storybook-preview.ts` to `.storybook/preview.ts`, and not the one of `stack/ui-web`: it keeps the story-parameter decorator and the pseudo-locale and has no CSS import. With a non-root `appRoot`, each import of `.claude/` in the copy takes one more `../` per folder level (`../../.claude/` for `app`).
4. **The build command.** Set nothing. The layer declares its script under `storybookBuild` of `layer.json`, so with `.claude/stack/angular/` vendored the screenshot jobs run `sh .claude/stack/angular/tooling/angular-storybook-build.sh` unless you set `UI_WEB_STORYBOOK_BUILD` yourself. The script reads `angular.json`, finds the one project with a `build-storybook` target and runs `npx ng run <project>:build-storybook`. It exits 2 and names the cause when `angular.json` is absent or not valid JSON (comments included), when no project or more than one has the target, or when the target's `outputDir` is set to another value than `storybook-static` (absent counts as `storybook-static`).

## The boundaries linter

`tooling/eslint.boundaries.mjs` is an ESLint flat config built on `eslint-plugin-boundaries` and `@eslint-community/eslint-plugin-eslint-comments`, and `tooling/angular-no-cycle.mjs` is the cycle rule it registers (the plugin has no cycle check). Both are vendored with the layer, so a change reaches you through the instructions sync and is never made by hand.

1. **Install:** `npm install --save-dev eslint@10.14.0 eslint-plugin-boundaries@7.4.2 @eslint-community/eslint-plugin-eslint-comments@4.8.1`.
2. **Wire it** in your ESLint config file, spreading the entries into your config and setting none of its rules to off. The options are the directories of the four layers relative to the application root (the repository root when `appRoot` is not set); each defaults to `src/<layer>`:

```js
import angularBoundaries from './.claude/stack/angular/tooling/eslint.boundaries.mjs';

export default [
  // ... your own entries, with your TypeScript parser for src/**/*.ts
  ...angularBoundaries({ core: 'src/core', ui: 'src/ui', features: 'src/features', app: 'src/app' }),
];
```

With a non-root `appRoot` the config file lies in the application root and the import takes one more `../` per folder level (`../.claude/stack/angular/tooling/eslint.boundaries.mjs` for `app`); install the packages of step 1 in the application root, where the config finds them.

3. **Run ESLint from the repository root or the application root.** The plugin matches the layer directories below the application root.

A palette group is a direct subfolder of `ui`, a feature a direct subfolder of `features`, and the adapters are `core/adapters`. The layer rules resolve imports as relative paths with TypeScript extensions; a project with path aliases sets its own `import/resolver` in an entry after these. The cycle rule resolves aliases itself, as the linkage of `stack/ui` does: it reads `baseUrl` and `paths` from `tsconfig.json` at the application root (and its relative `extends` chain; without the file it maps no alias), and a package specifier no mapping resolves is no edge. It follows a cycle through the barrel `index.ts` that sits directly in `features` or `ui`, and a barrel in `features` is held to `feature-entry` like an application file. <!-- check-references: allow -->

Every message starts with `[angular-boundaries/<rule>]`:

| rule | reported when |
|---|---|
| `layer-direction` | `ui` imports `core`, `features` or `app`; `core` imports `ui`, `features` or `app`; `features` imports `app` |
| `core-no-angular` | a file of `core` imports `@angular/*` |
| `feature-entry` | a file imports a feature other than its own by anything but its `index.ts` |
| `adapter-wiring` | a file outside `app` and outside `core/adapters` imports from `core/adapters` | <!-- check-references: allow -->
| `feature-cycle` | features import each other in a cycle; the message lists the members in order |
| `palette-cycle` | palette groups import each other in a cycle; the message lists the members in order |

An inline `eslint-disable` (any form, a blanket one included) that names or covers one of these rules is itself reported as an error by `@eslint-community/eslint-comments/no-restricted-disable`, with the file, the line and the silenced rule; a disable of an unrelated rule is left alone. Not detected, and judged by the Reviewer: a `@ts-ignore` or `@ts-expect-error`, an inline rule setting, and a block `/* eslint-disable ... */` or an `eslint-disable-line` that also names `@eslint-community/eslint-comments/no-restricted-disable` (it disables the reporting rule itself); the `-next-line` form naming it is reported. The structure checker below reports the block and the `-line` forms, and so closes that gap.

## The structure checker

`tooling/angular-structure.mjs` is a Node script with no dependency, run by the job `angular-structure` as `node .claude/stack/angular/tooling/angular-structure.mjs src`. It reads the source directory and prints one finding per line, `<path>[:<line>]: [angular-structure/<rule>] <message>`, then `angular-structure: OK` or `angular-structure: <n> findings`. Exit 0: clean. Exit 1: findings. Exit 2: a usage error, or a directory of the old layout under the application root (the message names the section "Migrating from the old layout" of `stack/ui/README.md`). The script finds the entities (base elements, blocks, screens, layouts) through `ui-entities.cjs` run on the application root (the repository root when `appRoot` is not set), and reads no config file. A project whose source directory is not `src` overrides `script` in its `.angular-structure-project` hook, which bootstrap seeds as an empty stub in your own part of `.gitlab-ci.yml`.

| rule | reported when |
|---|---|
| `unit-folder` | a folder holds more than one component, directive or pipe |
| `unit-test` | a component, directive or pipe has no `<name>.spec.ts` beside it |
| `screen-test` | a screen has no `<name>.spec.ts` beside it |
| `palette-size` | a folder at or below `src/ui/` holds more than 5 files; `_support/` and the `design/` subfolder of an element are outside the count |
| `feature-index` | a folder directly in `src/features/` has no `index.ts` |
| `feature-layout` | a component of a feature sits outside `screens/` and `blocks/`, or directly in one of them; a layout sits directly in `src/app/layouts/` |
| `palette` | a folder directly in a `src/ui/base/<group>/` or `src/ui/blocks/<domain>/`, other than `_support/`, holds no component file; a component sits directly in a group, in `src/ui/base/`, in `src/ui/blocks/` or in `src/ui/` instead of its own element folder |
| `description` | an exported component class is not preceded by a non-empty `/** */` comment |
| `feature-styles` | a feature holds a style file, a `styles`, `styleUrl` or `styleUrls` property, or a `<style>` element; a screen that links exactly one stylesheet, its own `design/<screen>.css`, is the one exception; a component that declares a palette element (a block of a feature included) is judged by `palette-styles`, and nothing in a `design/` folder is read |
| `screen-template` | the template of a feature component (a component under `screens/` or `blocks/` of a feature, inline or `templateUrl`) holds a tag other than the containers (`div`, `section`, `main`, `nav`, `header`, `footer`, `aside`, `article`, `ul`, `ol`, `li`, `ng-container`, `ng-template`), `router-outlet` and the selectors of the components under `src/ui/` and `src/features/`, a text node, an interpolation in a text position, or `title`, `placeholder`, `alt`, `aria-label` or `label` on a container; Angular control flow is allowed; a `<style>` element is left to `feature-styles`; an inline `template` that is no string literal is a finding; the findings at one line are one line joined with ` | ` |
| `palette-styles` | a component declaring a palette element (`implements DS-<NAME>@<v>` in a comment) links stylesheets other than the union of its elements' `styles` (the resolved `styles` of its entities, `extends` chain included, found through `ui-entities.cjs` from the application root; compared as normalized paths relative to it), or has a `styles` property, a `<style>` element, or no `encapsulation` or one other than `ViewEncapsulation.None`; a declared element with no entity, a problem of the entity or of its `extends` chain (a malformed passport, a level mismatch, an `extends` across levels, a missing base, a cycle), a `styleUrl` that is no string literal or has a backslash, a spread, an unreadable `encapsulation` and a non-literal `templateUrl` are findings too; the problems at one place are one line joined with ` | ` |
| `disable-ban` | an inline disable names the ban rule or a `boundaries/*` or `angular-boundaries/*` rule, in any form |

A folder that holds only `design/` is no finding of `palette` or `feature-index`: the script lists it in a `waiting for code:` line.

The checker checks no literal user-visible text beyond what `screen-template` rejects in a feature template: the rest stays with `ui-locale-check`.
